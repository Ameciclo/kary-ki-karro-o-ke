pub mod dynamic_fallback;
// ---------------------------------------------------------------------------
// Frame renderer — orchestrates background + text rendering for each frame.
// Ports the TypeScript ExportRenderer class.
// ---------------------------------------------------------------------------

pub mod background;
pub mod text;

use std::collections::{HashMap, HashSet};
use std::time::Instant;

use tiny_skia::Pixmap;

use crate::isa::{
    BgLayerDef, Program, SetupInstr, SlotState, Style, TextAlign, TextElementState, TimedInstr,
    VerticalPosition, WidgetState,
};
use background::{BlurBuffers, draw_background, parse_css_color};
use dynamic_fallback::intern_string;
use text::{TextRenderer, split_font_family};

#[allow(dead_code)]
pub struct Renderer {
    width: u32,
    height: u32,
    style: Style,
    fade_duration: f64,

    bg_layers: Vec<BgLayerDef>,
    slot_count: u32,
    effective_slot_count: u32,
    slots: Vec<Option<SlotState>>,

    /// Instruction pointer into sorted events array.
    ip: usize,
    events: Vec<TimedInstr>,

    /// Active text elements keyed by id.
    text_elements: HashMap<String, TextElementState>,

    /// Active interlude widgets keyed by id.
    widgets: HashMap<String, WidgetState>,

    /// Decoded images keyed by mediaRef.
    images: HashMap<String, Pixmap>,
    /// Current video frames keyed by mediaRef (updated per-frame by caller).
    video_frames: HashMap<String, Pixmap>,
    /// Video layer refs hidden this frame (outside their visible window): the
    /// caller toggles these so a layer is invisible before its startTime and
    /// after its content ends.
    hidden_videos: HashSet<String>,

    /// Reusable frame pixmap.
    pixmap: Pixmap,

    /// Text renderer (owns font system + cache).
    text_renderer: TextRenderer,

    /// Reusable blur buffers.
    blur_bufs: BlurBuffers,

    /// Cached background composite — populated on first frame when no video
    /// layers are present. Subsequent frames memcpy this into the frame pixmap
    /// instead of recompositing.
    bg_cache: Option<Vec<u8>>,
    /// Whether the background composite is invariant across frames (no video layers).
    bg_cacheable: bool,

    /// Timing accumulators (in seconds).
    pub time_bg: f64,
    pub time_text: f64,
    pub frame_count: u64,
}

impl Renderer {
    pub fn new(program: &Program, images: HashMap<String, Pixmap>) -> Self {
        let mut width = 1920u32;
        let mut height = 1080u32;
        let mut style = None;
        let mut slot_count = 0u32;
        let mut bg_layers = Vec::new();

        for instr in &program.setup {
            match instr {
                SetupInstr::SETUP {
                    width: w,
                    height: h,
                    style: s,
                    slot_count: sc,
                    ..
                } => {
                    width = *w;
                    height = *h;
                    style = Some(s.clone());
                    slot_count = *sc;
                }
                SetupInstr::BG_LAYER { layer } => {
                    bg_layers.push(layer.clone());
                }
                SetupInstr::FONT { .. } | SetupInstr::AUDIO { .. } => {}
            }
        }

        let style = style.expect("Program missing SETUP instruction");
        let fade_duration = style.fade_duration;

        let slots = vec![None; slot_count as usize];
        let pixmap = Pixmap::new(width, height).expect("Failed to create pixmap");

        // Collect every font-family string referenced by the program so the
        // cosmic-text FontSystem (whose fallback list is frozen at construction)
        // can resolve any user-specified family — including CJK fonts placed
        // later in a "Latin, CJK" list.
        let mut user_fonts: Vec<&'static str> = Vec::new();
        let push_family = |list: &str, dst: &mut Vec<&'static str>| {
            for name in split_font_family(list) {
                let interned = intern_string(name);
                if !dst.contains(&interned) {
                    dst.push(interned);
                }
            }
        };
        push_family(&style.font_family, &mut user_fonts);
        push_family(&style.ruby_font_family, &mut user_fonts);
        push_family(&style.tr_font_family, &mut user_fonts);
        for instr in &program.events {
            if let TimedInstr::TEXT_DRAW { font_family, .. } = instr {
                push_family(font_family, &mut user_fonts);
            }
        }

        let text_renderer = TextRenderer::new(user_fonts);
        let blur_bufs = BlurBuffers::new();

        let bg_cacheable = !bg_layers
            .iter()
            .any(|l| matches!(l, BgLayerDef::Video { .. }));

        Renderer {
            width,
            height,
            style: *style,
            fade_duration,
            bg_layers,
            slot_count,
            effective_slot_count: slot_count,
            slots,
            ip: 0,
            events: program.events.clone(),
            text_elements: HashMap::new(),
            widgets: HashMap::new(),
            images,
            video_frames: HashMap::new(),
            hidden_videos: HashSet::new(),
            pixmap,
            text_renderer,
            blur_bufs,
            bg_cache: None,
            bg_cacheable,
            time_bg: 0.0,
            time_text: 0.0,
            frame_count: 0,
        }
    }

    /// Render a single frame at the given time. Returns a reference to the
    /// internal pixmap's RGBA data.
    pub fn render_frame(&mut self, time: f64) -> &[u8] {
        self.advance_instructions(time);

        let t0 = Instant::now();
        if let Some(cache) = self.bg_cache.as_ref() {
            self.pixmap.data_mut().copy_from_slice(cache);
        } else {
            draw_background(
                &mut self.pixmap,
                &self.bg_layers,
                &self.images,
                &self.video_frames,
                &self.hidden_videos,
                self.width,
                self.height,
                &mut self.blur_bufs,
            );
            if self.bg_cacheable {
                self.bg_cache = Some(self.pixmap.data().to_vec());
            }
        }
        let t1 = Instant::now();

        self.text_renderer.draw_text_overlay(
            &mut self.pixmap,
            &self.slots,
            self.effective_slot_count,
            &self.style,
            time,
            self.width,
            self.height,
        );
        self.text_renderer.draw_text_elements(
            &mut self.pixmap,
            &self.text_elements,
            time,
            self.width,
            self.height,
        );
        self.draw_widgets(time);
        let t2 = Instant::now();

        self.time_bg += (t1 - t0).as_secs_f64();
        self.time_text += (t2 - t1).as_secs_f64();
        self.frame_count += 1;

        self.pixmap.data()
    }

    /// Ensure a video frame entry exists for the given mediaRef (pre-allocate).
    pub fn ensure_video_frame(&mut self, media_ref: String, width: u32, height: u32) {
        self.video_frames
            .entry(media_ref)
            .or_insert_with(|| Pixmap::new(width, height).expect("Failed to create video pixmap"));
    }

    /// Get a mutable reference to a video frame Pixmap for zero-copy updates.
    pub fn get_video_frame_mut(&mut self, media_ref: &str) -> Option<&mut Pixmap> {
        self.video_frames.get_mut(media_ref)
    }

    /// Hide or show a video layer for subsequent frames. Hidden layers are not
    /// drawn (used to keep a video invisible outside its visible window).
    pub fn set_video_hidden(&mut self, media_ref: &str, hidden: bool) {
        if hidden {
            self.hidden_videos.insert(media_ref.to_string());
        } else {
            self.hidden_videos.remove(media_ref);
        }
    }

    /// Clear all video frames (to release memory after a batch).
    #[allow(dead_code)]
    pub fn clear_video_frames(&mut self) {
        self.video_frames.clear();
    }

    /// Get the canvas width.
    #[allow(dead_code)]
    pub fn width(&self) -> u32 {
        self.width
    }

    /// Get the canvas height.
    #[allow(dead_code)]
    pub fn height(&self) -> u32 {
        self.height
    }

    /// Draw active interlude widgets (`dots` / `progress`) centered at the lyric
    /// anchor. Mirrors `drawInterludes` in Preview.svelte.
    fn draw_widgets(&mut self, time: f64) {
        if self.widgets.is_empty() {
            return;
        }
        let style = &self.style;
        let f = self.fade_duration;
        let w = self.width as f32;
        let h = self.height as f32;
        let r = (style.text_size * 0.18) as f32;
        let spacing = r * 3.2;
        let pixmap = &mut self.pixmap;

        for widget in self.widgets.values() {
            let start = widget.draw_time;
            let end = widget.end_time;
            if end - start <= 0.0 || time < start || time > end {
                continue;
            }

            let mut opacity = 1.0f64;
            if f > 0.0 && time < start + f {
                opacity = ((time - start) / f).max(0.0);
            }
            if f > 0.0 && time > end - f {
                opacity = opacity.min(((end - time) / f).max(0.0));
            }
            if opacity <= 0.0 {
                continue;
            }

            let progress = (((time - start) / (end - start)).clamp(0.0, 1.0)) as f32;
            let op = opacity as f32;

            if widget.kind == "progress" {
                let usable_w = w - 2.0 * style.padding as f32;
                let size = widget.size.unwrap_or(0.5).clamp(0.0, 1.0) as f32;
                let bar_w = size * usable_w;
                let bar_h = (style.text_size * 0.22) as f32;
                let left = match style.text_align {
                    TextAlign::Left => style.padding as f32,
                    TextAlign::Right => w - style.padding as f32 - bar_w,
                    TextAlign::Center => (w - bar_w) / 2.0,
                };
                let cy = match style.vertical_position {
                    VerticalPosition::Top => style.padding as f32 + bar_h / 2.0,
                    VerticalPosition::Bottom => h - style.padding as f32 - bar_h / 2.0,
                    VerticalPosition::Middle => h / 2.0,
                };
                let top = cy - bar_h / 2.0;
                fill_rect_css(pixmap, left, top, bar_w, bar_h, &style.dark_text_color, op);
                fill_rect_css(pixmap, left, top, bar_w * progress, bar_h, &style.text_color, op);
                if style.outline_width > 0.0 {
                    stroke_rect_css(
                        pixmap,
                        left,
                        top,
                        bar_w,
                        bar_h,
                        &style.outline_color,
                        (style.outline_width * 2.0) as f32,
                        op,
                    );
                }
                continue;
            }

            // --- dots ---
            let count = widget.count.max(1);
            let total_w = (count as f32 - 1.0) * spacing;
            let first_x = match style.text_align {
                TextAlign::Left => style.padding as f32 + r,
                TextAlign::Right => w - style.padding as f32 - r - total_w,
                TextAlign::Center => (w - total_w) / 2.0,
            };
            let cy = match style.vertical_position {
                VerticalPosition::Top => style.padding as f32 + r,
                VerticalPosition::Bottom => h - style.padding as f32 - r,
                VerticalPosition::Middle => h / 2.0,
            };
            let ow = (style.outline_width * 2.0) as f32;
            let wipe = widget.fill.as_deref() == Some("wipe");

            if wipe {
                // Row-wide sharp boundary like lyric text: all dots dark, then
                // the swept portion redrawn bright via a rectangular clip mask.
                let dark = &style.dark_text_color;
                let bright = &style.text_color;
                let row_left = first_x - r;
                let row_right = first_x + total_w + r;
                let split_x = row_left + progress * (row_right - row_left);

                for i in 0..count {
                    let x = first_x + i as f32 * spacing;
                    let (dr, dg, db, da) = parse_css_color(dark);
                    fill_circle_rgba(pixmap, x, cy, r, dr, dg, db, (da * op).clamp(0.0, 1.0));
                    if style.outline_width > 0.0 {
                        stroke_circle(pixmap, x, cy, r, &style.outline_color, ow, op);
                    }
                }

                let mask = rect_mask(
                    pixmap.width(),
                    pixmap.height(),
                    row_left,
                    cy - r - ow,
                    split_x - row_left,
                    2.0 * (r + ow),
                );
                for i in 0..count {
                    let x = first_x + i as f32 * spacing;
                    let (br, bg, bb, ba) = parse_css_color(bright);
                    fill_circle_masked(
                        pixmap,
                        x,
                        cy,
                        r,
                        br,
                        bg,
                        bb,
                        (ba * op).clamp(0.0, 1.0),
                        mask.as_ref(),
                    );
                }
                continue;
            }

            // fade: interpolate dark→bright in OKLab for a perceptually uniform
            // per-dot fade. Drawing a single mixed dot avoids gamma-space alpha
            // stacking (fast-then-slow).
            let dark = parse_css_color(&style.dark_text_color);
            let bright = parse_css_color(&style.text_color);
            for i in 0..count {
                let x = first_x + i as f32 * spacing;
                let dot_progress = (progress * count as f32 - i as f32).clamp(0.0, 1.0);
                let (cr, cg, cb, ca) = mix_oklab(dark, bright, dot_progress);

                fill_circle_rgba(pixmap, x, cy, r, cr, cg, cb, (ca * op).clamp(0.0, 1.0));
                if style.outline_width > 0.0 {
                    stroke_circle(pixmap, x, cy, r, &style.outline_color, ow, op);
                }
            }
        }
    }

    // -----------------------------------------------------------------------
    // Instruction processing — same logic as TypeScript
    // -----------------------------------------------------------------------

    fn advance_instructions(&mut self, time: f64) {
        while self.ip < self.events.len() {
            let instr = &self.events[self.ip];
            if instr.time() > time {
                break;
            }

            match instr {
                TimedInstr::DRAW {
                    slot,
                    text,
                    text_color,
                    dark_text_color,
                    fill,
                    time: draw_time,
                    ws_discard,
                    gaps,
                    sublines,
                    y,
                    height,
                    ..
                } => {
                    self.slots[*slot as usize] = Some(SlotState {
                        text: text.clone(),
                        text_color: text_color.clone(),
                        dark_text_color: dark_text_color.clone(),
                        draw_time: *draw_time,
                        clear_time: -1.0,
                        fill: fill.clone(),
                        ws_discard: *ws_discard,
                        gaps: gaps.clone(),
                        sublines: sublines.clone(),
                        y: *y,
                        height: *height,
                    });
                }
                TimedInstr::UNDRAW { slot, time: t, .. } => {
                    if let Some(s) = self.slots[*slot as usize].as_mut() {
                        s.clear_time = *t;
                    }
                }
                TimedInstr::SEGMENT_START {
                    effective_slots, ..
                } => {
                    self.effective_slot_count = *effective_slots;
                }
                TimedInstr::SEGMENT_CLEAR { time: t, .. } => {
                    // Clear all slots that have completed their fade-out
                    for slot in self.slots.iter_mut() {
                        if let Some(s) = slot
                            && s.clear_time >= 0.0
                        {
                            *slot = None;
                        }
                    }
                    // Force-clear any remaining active slots
                    for s in self.slots.iter_mut().flatten() {
                        s.clear_time = *t;
                    }
                }
                TimedInstr::TEXT_DRAW {
                    time: draw_time,
                    id,
                    text,
                    x,
                    y,
                    font_family,
                    font_weight,
                    font_size,
                    font_style,
                    color,
                    outline_width,
                    outline_color,
                    opacity,
                    fade_in,
                    fade_out,
                    duration,
                    ..
                } => {
                    self.text_elements.insert(
                        id.clone(),
                        TextElementState {
                            id: id.clone(),
                            text: text.clone(),
                            x: *x,
                            y: *y,
                            font_family: font_family.clone(),
                            font_weight: *font_weight,
                            font_size: *font_size,
                            font_style: font_style.clone(),
                            color: color.clone(),
                            outline_width: *outline_width,
                            outline_color: outline_color.clone(),
                            opacity: *opacity,
                            fade_in: *fade_in,
                            fade_out: *fade_out,
                            draw_time: *draw_time,
                            duration: *duration,
                            clear_time: -1.0,
                        },
                    );
                }
                TimedInstr::TEXT_UNDRAW { id, time: t, .. } => {
                    if let Some(te) = self.text_elements.get_mut(id) {
                        te.clear_time = *t;
                    }
                }
                TimedInstr::WIDGET_DRAW {
                    time: draw_time,
                    end_time,
                    id,
                    kind,
                    count,
                    fill,
                    size,
                } => {
                    self.widgets.insert(
                        id.clone(),
                        WidgetState {
                            id: id.clone(),
                            kind: kind.clone(),
                            count: *count,
                            fill: fill.clone(),
                            size: *size,
                            draw_time: *draw_time,
                            end_time: *end_time,
                        },
                    );
                }
                TimedInstr::WIDGET_UNDRAW { id, .. } => {
                    self.widgets.remove(id);
                }
                TimedInstr::END { .. } => {}
            }

            self.ip += 1;
        }

        // Garbage-collect fully faded-out slots
        for slot in self.slots.iter_mut() {
            if let Some(s) = slot
                && s.clear_time >= 0.0
            {
                if self.fade_duration > 0.0 {
                    if time >= s.clear_time + self.fade_duration {
                        *slot = None;
                    }
                } else {
                    *slot = None;
                }
            }
        }

        // Garbage-collect fully faded-out text elements
        self.text_elements.retain(|_, te| {
            if te.clear_time >= 0.0 {
                if te.fade_out > 0.0 {
                    time < te.clear_time + te.fade_out
                } else {
                    false
                }
            } else {
                true
            }
        });
    }
}

// ---------------------------------------------------------------------------
// Widget drawing helpers
// ---------------------------------------------------------------------------

fn widget_color(css: &str, opacity: f32) -> tiny_skia::Color {
    let (r, g, b, a) = parse_css_color(css);
    tiny_skia::Color::from_rgba(
        r.clamp(0.0, 1.0),
        g.clamp(0.0, 1.0),
        b.clamp(0.0, 1.0),
        (a * opacity).clamp(0.0, 1.0),
    )
    .unwrap_or(tiny_skia::Color::TRANSPARENT)
}

fn fill_circle_rgba(
    pixmap: &mut Pixmap,
    cx: f32,
    cy: f32,
    r: f32,
    cr: f32,
    cg: f32,
    cb: f32,
    ca: f32,
) {
    fill_circle_masked(pixmap, cx, cy, r, cr, cg, cb, ca, None);
}

fn fill_circle_masked(
    pixmap: &mut Pixmap,
    cx: f32,
    cy: f32,
    r: f32,
    cr: f32,
    cg: f32,
    cb: f32,
    ca: f32,
    mask: Option<&tiny_skia::Mask>,
) {
    let mut pb = tiny_skia::PathBuilder::new();
    pb.push_circle(cx, cy, r);
    if let Some(path) = pb.finish() {
        let mut paint = tiny_skia::Paint::default();
        paint.set_color(
            tiny_skia::Color::from_rgba(
                cr.clamp(0.0, 1.0),
                cg.clamp(0.0, 1.0),
                cb.clamp(0.0, 1.0),
                ca.clamp(0.0, 1.0),
            )
            .unwrap_or(tiny_skia::Color::TRANSPARENT),
        );
        paint.anti_alias = true;
        pixmap.fill_path(
            &path,
            &paint,
            tiny_skia::FillRule::Winding,
            tiny_skia::Transform::identity(),
            mask,
        );
    }
}

/// Build a clip mask covering the given rect, or `None` if the rect is empty.
fn rect_mask(
    width: u32,
    height: u32,
    x: f32,
    y: f32,
    w: f32,
    h: f32,
) -> Option<tiny_skia::Mask> {
    if w <= 0.0 || h <= 0.0 {
        return None;
    }
    let rect = tiny_skia::Rect::from_xywh(x, y, w, h)?;
    let mut mask = tiny_skia::Mask::new(width, height)?;
    let path = tiny_skia::PathBuilder::from_rect(rect);
    mask.fill_path(
        &path,
        tiny_skia::FillRule::Winding,
        true,
        tiny_skia::Transform::identity(),
    );
    Some(mask)
}

fn fill_rect_css(pixmap: &mut Pixmap, x: f32, y: f32, w: f32, h: f32, css: &str, opacity: f32) {
    if w <= 0.0 || h <= 0.0 {
        return;
    }
    if let Some(rect) = tiny_skia::Rect::from_xywh(x, y, w, h) {
        let mut paint = tiny_skia::Paint::default();
        paint.set_color(widget_color(css, opacity));
        paint.anti_alias = true;
        pixmap.fill_rect(rect, &paint, tiny_skia::Transform::identity(), None);
    }
}

fn stroke_rect_css(
    pixmap: &mut Pixmap,
    x: f32,
    y: f32,
    w: f32,
    h: f32,
    css: &str,
    width: f32,
    opacity: f32,
) {
    if w <= 0.0 || h <= 0.0 {
        return;
    }
    if let Some(rect) = tiny_skia::Rect::from_xywh(x, y, w, h) {
        let path = tiny_skia::PathBuilder::from_rect(rect);
        let mut paint = tiny_skia::Paint::default();
        paint.set_color(widget_color(css, opacity));
        paint.anti_alias = true;
        let stroke = tiny_skia::Stroke {
            width,
            ..Default::default()
        };
        pixmap.stroke_path(
            &path,
            &paint,
            &stroke,
            tiny_skia::Transform::identity(),
            None,
        );
    }
}

// -- OKLab perceptual color interpolation ----------------------------------

fn srgb_to_linear(x: f32) -> f32 {
    if x <= 0.04045 {
        x / 12.92
    } else {
        ((x + 0.055) / 1.055).powf(2.4)
    }
}

fn linear_to_srgb(x: f32) -> f32 {
    if x <= 0.0031308 {
        12.92 * x
    } else {
        1.055 * x.powf(1.0 / 2.4) - 0.055
    }
}

/// (sRGB r,g,b,a in 0..1) → OKLab (L,a,b,alpha).
fn rgba_to_oklab(c: (f32, f32, f32, f32)) -> (f32, f32, f32, f32) {
    let lr = srgb_to_linear(c.0);
    let lg = srgb_to_linear(c.1);
    let lb = srgb_to_linear(c.2);
    let l = (0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb).cbrt();
    let m = (0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb).cbrt();
    let s = (0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb).cbrt();
    (
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
        c.3,
    )
}

/// OKLab (L,a,b,alpha) → (sRGB r,g,b,a in 0..1).
fn oklab_to_rgba(o: (f32, f32, f32, f32)) -> (f32, f32, f32, f32) {
    let l_ = o.0 + 0.3963377774 * o.1 + 0.2158037573 * o.2;
    let m_ = o.0 - 0.1055613458 * o.1 - 0.0638541728 * o.2;
    let s_ = o.0 - 0.0894841775 * o.1 - 1.291485548 * o.2;
    let l = l_ * l_ * l_;
    let m = m_ * m_ * m_;
    let s = s_ * s_ * s_;
    (
        linear_to_srgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
        linear_to_srgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
        linear_to_srgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
        o.3,
    )
}

/// Perceptually uniform mix of two sRGB colors at t∈[0,1] via OKLab.
fn mix_oklab(c0: (f32, f32, f32, f32), c1: (f32, f32, f32, f32), t: f32) -> (f32, f32, f32, f32) {
    let a = rgba_to_oklab(c0);
    let b = rgba_to_oklab(c1);
    oklab_to_rgba((
        a.0 + (b.0 - a.0) * t,
        a.1 + (b.1 - a.1) * t,
        a.2 + (b.2 - a.2) * t,
        a.3 + (b.3 - a.3) * t,
    ))
}

fn stroke_circle(
    pixmap: &mut Pixmap,
    cx: f32,
    cy: f32,
    r: f32,
    css: &str,
    width: f32,
    opacity: f32,
) {
    let mut pb = tiny_skia::PathBuilder::new();
    pb.push_circle(cx, cy, r);
    if let Some(path) = pb.finish() {
        let mut paint = tiny_skia::Paint::default();
        paint.set_color(widget_color(css, opacity));
        paint.anti_alias = true;
        let stroke = tiny_skia::Stroke {
            width,
            ..Default::default()
        };
        pixmap.stroke_path(
            &path,
            &paint,
            &stroke,
            tiny_skia::Transform::identity(),
            None,
        );
    }
}

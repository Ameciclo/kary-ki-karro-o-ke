// ---------------------------------------------------------------------------
// Frame renderer — orchestrates background + text rendering for each frame.
// Ports the TypeScript ExportRenderer class.
// ---------------------------------------------------------------------------

pub mod background;
pub mod text;

use std::collections::HashMap;
use std::time::Instant;

use tiny_skia::Pixmap;

use crate::isa::{BgLayerDef, Program, SetupInstr, SlotState, Style, TextElementState, TimedInstr};
use background::{BlurBuffers, draw_background};
use text::TextRenderer;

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

    /// Decoded images keyed by mediaRef.
    images: HashMap<String, Pixmap>,
    /// Current video frames keyed by mediaRef (updated per-frame by caller).
    video_frames: HashMap<String, Pixmap>,

    /// Reusable frame pixmap.
    pixmap: Pixmap,

    /// Text renderer (owns font system + cache).
    text_renderer: TextRenderer,

    /// Reusable blur buffers.
    blur_bufs: BlurBuffers,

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
        let text_renderer = TextRenderer::new();
        let blur_bufs = BlurBuffers::new();

        Renderer {
            width,
            height,
            style,
            fade_duration,
            bg_layers,
            slot_count,
            effective_slot_count: slot_count,
            slots,
            ip: 0,
            events: program.events.clone(),
            text_elements: HashMap::new(),
            images,
            video_frames: HashMap::new(),
            pixmap,
            text_renderer,
            blur_bufs,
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
        draw_background(
            &mut self.pixmap,
            &self.bg_layers,
            &self.images,
            &self.video_frames,
            self.width,
            self.height,
            &mut self.blur_bufs,
        );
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
                    ..
                } => {
                    self.slots[*slot as usize] = Some(SlotState {
                        text: text.clone(),
                        text_color: text_color.clone(),
                        dark_text_color: dark_text_color.clone(),
                        draw_time: *draw_time,
                        clear_time: -1.0,
                        fill: fill.clone(),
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
                    color,
                    outline_width,
                    outline_color,
                    opacity,
                    fade_in,
                    fade_out,
                    duration,
                    ..
                } => {
                    self.text_elements.insert(id.clone(), TextElementState {
                        id: id.clone(),
                        text: text.clone(),
                        x: *x,
                        y: *y,
                        font_family: font_family.clone(),
                        font_weight: *font_weight,
                        font_size: *font_size,
                        color: color.clone(),
                        outline_width: *outline_width,
                        outline_color: outline_color.clone(),
                        opacity: *opacity,
                        fade_in: *fade_in,
                        fade_out: *fade_out,
                        draw_time: *draw_time,
                        duration: *duration,
                        clear_time: -1.0,
                    });
                }
                TimedInstr::TEXT_UNDRAW { id, time: t, .. } => {
                    if let Some(te) = self.text_elements.get_mut(id) {
                        te.clear_time = *t;
                    }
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

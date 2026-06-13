// ---------------------------------------------------------------------------
// Text renderer — draws styled text with partial fill, fade, and outline
// using cosmic-text for font loading/shaping and tiny-skia for rasterization.
//
// Mirrors the TypeScript ExportRenderer's drawTextOverlay() logic.
// ---------------------------------------------------------------------------

use cosmic_text::{
    Attrs, Buffer, Color as CColor, Family, FontSystem, Metrics, Shaping, SwashCache, Weight,
};
use tiny_skia::Pixmap;

use crate::isa::{FillSpec, GapKind, SlotState, Style, TextAlign, TextElementState};
use unicode_script::{Script, UnicodeScript};

/// CJK ideograph or Japanese kana — kept tight by `GapKind::Auto`.
fn is_cjk(ch: char) -> bool {
    matches!(ch.script(), Script::Han | Script::Hiragana | Script::Katakana)
}

/// Whether the boundary between `left` and `right` should render a space glyph.
fn gap_renders_space(kind: GapKind, left: &str, right: &str) -> bool {
    match kind {
        GapKind::Tight => false,
        GapKind::Space => true,
        GapKind::Auto => {
            let l = left.chars().last();
            let r = right.chars().next();
            !matches!((l, r), (Some(l), Some(r)) if is_cjk(l) && is_cjk(r))
        }
    }
}
use std::collections::HashMap;

use super::background::parse_css_color;
use super::dynamic_fallback::DynamicFallback;

/// Manages font loading and text measurement/rendering.
pub struct TextRenderer {
    pub font_system: FontSystem,
    pub swash_cache: SwashCache,
}

/// Split a CSS-style font-family list into individual family names, stripping
/// quotes and skipping CSS generics.
pub fn split_font_family(family_list: &str) -> impl Iterator<Item = &str> {
    family_list.split(',').filter_map(|part| {
        let part = part.trim().trim_matches(|c| c == '\'' || c == '"');
        if part.is_empty() {
            return None;
        }
        match part.to_lowercase().as_str() {
            "serif" | "sans-serif" | "monospace" | "cursive" | "fantasy" => None,
            _ => Some(part),
        }
    })
}

fn style_from_str(s: &str) -> cosmic_text::Style {
    match s.to_lowercase().as_str() {
        "normal" => cosmic_text::Style::Normal,
        "italic" => cosmic_text::Style::Italic,
        "oblique" => cosmic_text::Style::Oblique,
        _ => cosmic_text::Style::Normal,
    }
}

/// Bundle of per-run font settings passed to the measure/draw routines.
struct FontSpec<'a> {
    size: f32,
    family: &'a str,
    weight: u16,
    style: &'a str,
    letter_spacing: f32,
}

impl<'a> FontSpec<'a> {
    /// Primary font settings derived from a song `Style`.
    fn from_style(style: &'a Style) -> Self {
        FontSpec {
            size: style.text_size as f32,
            family: &style.font_family,
            weight: style.font_weight as u16,
            style: &style.font_style,
            letter_spacing: style.letter_spacing as f32,
        }
    }
}

/// 8-direction pixel offsets for drawing a text outline at width `ow`.
fn outline_offsets(ow: f32) -> [(f32, f32); 8] {
    [
        (-ow, 0.0),
        (ow, 0.0),
        (0.0, -ow),
        (0.0, ow),
        (-ow, -ow),
        (ow, -ow),
        (-ow, ow),
        (ow, ow),
    ]
}

impl TextRenderer {
    /// Create a TextRenderer with the given user font family names installed
    /// as the fallback chain (both common and per-script). Pass the union of
    /// every family string referenced by the program — the fallback list is
    /// frozen at FontSystem construction time and cannot be changed later.
    pub fn new(user_fonts: Vec<&'static str>) -> Self {
        let mut db = cosmic_text::fontdb::Database::new();
        db.load_system_fonts();
        let fallback = DynamicFallback::new(user_fonts);
        let font_system =
            FontSystem::new_with_locale_and_db_and_fallback("en-US".to_string(), db, fallback);
        Self {
            font_system,
            swash_cache: SwashCache::new(),
        }
    }

    /// Draw the text overlay for all active slots at the given time.
    pub fn draw_text_overlay(
        &mut self,
        pixmap: &mut Pixmap,
        slots: &[Option<SlotState>],
        _slot_count: u32,
        style: &Style,
        time: f64,
        width: u32,
        _height: u32,
    ) {
        let active_count = slots.iter().filter(|s| s.is_some()).count();
        if active_count == 0 {
            return;
        }

        let font_size = style.text_size as f32;
        let fade_duration = style.fade_duration;
        let padding = style.padding as f32;

        for slot in slots.iter().flatten() {
            let text = &slot.text;

            // Compute fade opacity
            let mut opacity: f32 = 1.0;
            if fade_duration > 0.0 {
                if slot.clear_time >= 0.0 {
                    let elapsed = (time - slot.clear_time).max(0.0) as f32;
                    opacity = 1.0 - (elapsed / fade_duration as f32).min(1.0);
                } else {
                    let elapsed = (time - slot.draw_time).max(0.0) as f32;
                    opacity = (elapsed / fade_duration as f32).min(1.0);
                }
                if opacity <= 0.0 {
                    continue;
                }
            }

            let ruby = slot.sublines.iter().find(|s| s.kind == "ruby");
            let tr = slot.sublines.iter().find(|s| s.kind == "tr");

            let ruby_px = font_size * style.ruby_size as f32;
            let ruby_reserve = if ruby.is_some() {
                style.ruby_gap as f32 + ruby_px
            } else {
                0.0
            };
            let y = slot.y as f32 + ruby_reserve;

            let primary_tokens: Vec<&str> = text.split_whitespace().collect();
            if primary_tokens.is_empty() {
                continue;
            }

            let mut cells = Vec::new();

            let primary_font = FontSpec::from_style(style);
            let ruby_font = FontSpec {
                size: ruby_px,
                family: if style.ruby_font_family.is_empty() {
                    &style.font_family
                } else {
                    &style.ruby_font_family
                },
                weight: style.ruby_font_weight as u16,
                style: &style.ruby_font_style,
                letter_spacing: 0.0,
            };

            for (i, &p) in primary_tokens.iter().enumerate() {
                let r = ruby.and_then(|r_spec| r_spec.tokens.get(i).map(|s| s.as_str()));
                let mut rw = 0.0;
                if let Some(r_text) = r
                    && r_text != "_"
                {
                    rw = self.measure_text(r_text, &ruby_font);
                }
                let pw = self.measure_text(p, &primary_font);
                let cell_width = pw.max(rw);
                // Byte offset of this token within `text` (split_whitespace
                // yields slices into `text`), used to position ruby above its
                // token in keep mode by walking the rendered primary string.
                let start = p.as_ptr() as usize - text.as_ptr() as usize;

                cells.push((p, r, pw, rw, cell_width, start));
            }

            // Kept space between discard cells: primary-font space advance
            // (no trailing letter-spacing, matching the canvas renderer).
            let space_gap = if slot.ws_discard {
                self.measure_text(" ", &primary_font)
            } else {
                0.0
            };
            // Per-gap advance: a kept space glyph, else inter-cell letter-spacing.
            let gap_adv = |i: usize| -> f32 {
                let kind = slot.gaps.get(i).copied().unwrap_or(GapKind::Auto);
                if gap_renders_space(kind, primary_tokens[i], primary_tokens[i + 1]) {
                    space_gap
                } else {
                    style.letter_spacing as f32
                }
            };

            // Keep mode draws the primary as one string, so its width is the
            // whole-string advance (inter-glyph letter-spacing only). Discard
            // mode lays out collapsed cells spaced per-gap.
            let total_width = if slot.ws_discard {
                let cells_w = cells.iter().map(|c| c.4).sum::<f32>();
                let gaps_w = (0..cells.len().saturating_sub(1)).map(&gap_adv).sum::<f32>();
                cells_w + gaps_w
            } else {
                self.measure_text(text, &primary_font)
            };

            let x_pos = match style.text_align {
                TextAlign::Left => padding,
                TextAlign::Right => width as f32 - padding,
                TextAlign::Center => width as f32 / 2.0,
            };

            let text_left = match style.text_align {
                TextAlign::Left => x_pos,
                TextAlign::Right => x_pos - total_width,
                TextAlign::Center => x_pos - total_width / 2.0,
            };

            // Absolute left edges (primary_x, ruby_x) per cell. Discard mode
            // walks collapsed cells; keep mode positions each token at its
            // offset within the rendered primary string so ruby lines up.
            let ls = style.letter_spacing as f32;
            let mut positions: Vec<(f32, f32)> = Vec::with_capacity(cells.len());
            if slot.ws_discard {
                let mut cursor = text_left;
                for (i, &(_p, _r, pw, rw, cell_width, _start)) in cells.iter().enumerate() {
                    positions.push((
                        cursor + (cell_width - pw) / 2.0,
                        cursor + (cell_width - rw) / 2.0,
                    ));
                    cursor += cell_width;
                    if i + 1 < cells.len() {
                        cursor += gap_adv(i);
                    }
                }
            } else {
                for &(_p, _r, pw, rw, _cell_width, start) in &cells {
                    let prefix_adv = if start == 0 {
                        0.0
                    } else {
                        self.measure_text(&text[..start], &primary_font) + ls
                    };
                    let primary_x = text_left + prefix_adv;
                    positions.push((primary_x, primary_x + (pw - rw) / 2.0));
                }
            }

            // Outline for primary
            if slot.ws_discard && style.outline_width > 0.0 && style.outline_color != "none" {
                let outline_color = self.make_color(&style.outline_color, opacity);
                let ow = style.outline_width as f32;
                for (idx, &(p, _r, _pw, _rw, _cell_width, _start)) in cells.iter().enumerate() {
                    let primary_x = positions[idx].0;
                    for &(dx, dy) in &outline_offsets(ow) {
                        self.draw_text(
                            pixmap,
                            p,
                            primary_x + dx,
                            y + dy,
                            &primary_font,
                            outline_color,
                            None,
                        );
                    }
                }
            } else if !slot.ws_discard && style.outline_width > 0.0 && style.outline_color != "none"
            {
                let outline_color = self.make_color(&style.outline_color, opacity);
                let ow = style.outline_width as f32;
                for &(dx, dy) in &outline_offsets(ow) {
                    self.draw_text(
                        pixmap,
                        text,
                        text_left + dx,
                        y + dy,
                        &primary_font,
                        outline_color,
                        None,
                    );
                }
            }

            // Fill and Ruby
            let ruby_y = y - ruby_px - style.ruby_gap as f32;

            for (i, &(p, r, pw, rw, _cell_width, _start)) in cells.iter().enumerate() {
                let (primary_x, ruby_x) = positions[i];

                let mut progress = 1.0;
                if let Some(ref fill) = slot.fill {
                    if let Some(ref words) = fill.words {
                        if i < words.len() {
                            let w = &words[i];
                            if time <= w.start {
                                progress = 0.0;
                            } else if time >= w.end {
                                progress = 1.0;
                            } else {
                                progress = (time - w.start) / (w.end - w.start);
                            }
                        }
                    } else if time <= fill.start_time {
                        progress = 0.0;
                    } else if time >= fill.end_time {
                        progress = 1.0;
                    } else {
                        progress = (time - fill.start_time) / (fill.end_time - fill.start_time);
                    }
                }

                if slot.ws_discard {
                    let split_x = primary_x + pw * progress as f32;

                    let bright_color = self.make_color(&slot.text_color, opacity);
                    self.draw_text(
                        pixmap,
                        p,
                        primary_x,
                        y,
                        &primary_font,
                        bright_color,
                        Some((primary_x, split_x)),
                    );

                    let dark_color = self.make_color(&slot.dark_text_color, opacity);
                    self.draw_text(
                        pixmap,
                        p,
                        primary_x,
                        y,
                        &primary_font,
                        dark_color,
                        Some((split_x, width as f32)),
                    );
                }

                if let Some(r_text) = r
                    && r_text != "_"
                {
                    let split_r = ruby_x + rw * progress as f32;

                    if style.ruby_outline_width > 0.0 && style.ruby_outline_color != "none" {
                        let outline_color = self.make_color(&style.ruby_outline_color, opacity);
                        let ow = style.ruby_outline_width as f32;
                        for &(dx, dy) in &outline_offsets(ow) {
                            self.draw_text(
                                pixmap,
                                r_text,
                                ruby_x + dx,
                                ruby_y + dy,
                                &ruby_font,
                                outline_color,
                                None,
                            );
                        }
                    }

                    let ruby_bright = self.make_color(&style.ruby_color, opacity);
                    self.draw_text(
                        pixmap,
                        r_text,
                        ruby_x,
                        ruby_y,
                        &ruby_font,
                        ruby_bright,
                        Some((ruby_x, split_r)),
                    );

                    let ruby_dark = self.make_color(&style.ruby_dark_color, opacity);
                    self.draw_text(
                        pixmap,
                        r_text,
                        ruby_x,
                        ruby_y,
                        &ruby_font,
                        ruby_dark,
                        Some((split_r, width as f32)),
                    );
                }
            }

            if !slot.ws_discard {
                if let Some(ref fill) = slot.fill {
                    if time < fill.start_time {
                        let color = self.make_color(&slot.dark_text_color, opacity);
                        self.draw_text(pixmap, text, text_left, y, &primary_font, color, None);
                    } else if time >= fill.end_time {
                        let color = self.make_color(&slot.text_color, opacity);
                        self.draw_text(pixmap, text, text_left, y, &primary_font, color, None);
                    } else {
                        let split_x = self.compute_split_x(
                            text,
                            text_left,
                            total_width,
                            fill,
                            time,
                            &primary_font,
                        );
                        let bright_color = self.make_color(&slot.text_color, opacity);
                        self.draw_text(
                            pixmap,
                            text,
                            text_left,
                            y,
                            &primary_font,
                            bright_color,
                            Some((text_left, split_x)),
                        );
                        let dark_color = self.make_color(&slot.dark_text_color, opacity);
                        self.draw_text(
                            pixmap,
                            text,
                            text_left,
                            y,
                            &primary_font,
                            dark_color,
                            Some((split_x, width as f32)),
                        );
                    }
                } else {
                    let color = self.make_color(&slot.text_color, opacity);
                    self.draw_text(pixmap, text, text_left, y, &primary_font, color, None);
                }
            }

            if let Some(tr_spec) = tr {
                let tr_px = font_size * style.tr_size as f32;
                let tr_y = y + font_size + style.tr_gap as f32;
                let tr_font_spec = FontSpec {
                    size: tr_px,
                    family: if style.tr_font_family.is_empty() {
                        &style.font_family
                    } else {
                        &style.tr_font_family
                    },
                    weight: style.tr_font_weight as u16,
                    style: &style.tr_font_style,
                    letter_spacing: 0.0,
                };
                let tr_width = self.measure_text(&tr_spec.text, &tr_font_spec);

                let tr_left = match style.text_align {
                    TextAlign::Left => padding,
                    TextAlign::Right => width as f32 - padding - tr_width,
                    TextAlign::Center => width as f32 / 2.0 - tr_width / 2.0,
                };

                if style.tr_outline_width > 0.0 && style.tr_outline_color != "none" {
                    let outline_color = self.make_color(&style.tr_outline_color, opacity);
                    let ow = style.tr_outline_width as f32;
                    for &(dx, dy) in &outline_offsets(ow) {
                        self.draw_text(
                            pixmap,
                            &tr_spec.text,
                            tr_left + dx,
                            tr_y + dy,
                            &tr_font_spec,
                            outline_color,
                            None,
                        );
                    }
                }

                let tr_color = self.make_color(&style.tr_color, opacity);
                self.draw_text(
                    pixmap,
                    &tr_spec.text,
                    tr_left,
                    tr_y,
                    &tr_font_spec,
                    tr_color,
                    None,
                );
            }
        }
    }

    pub fn draw_text_elements(
        &mut self,
        pixmap: &mut Pixmap,
        elements: &HashMap<String, TextElementState>,
        time: f64,
        width: u32,
        height: u32,
    ) {
        for el in elements.values() {
            let el_end = el.draw_time + el.duration;

            // Compute fade opacity
            let mut fade_opacity: f32 = 1.0;
            if el.fade_in > 0.0 && time < el.draw_time + el.fade_in {
                fade_opacity = ((time - el.draw_time) / el.fade_in).max(0.0) as f32;
            }
            if el.fade_out > 0.0 && time > el_end - el.fade_out {
                let out_frac = ((el_end - time) / el.fade_out).max(0.0) as f32;
                fade_opacity = fade_opacity.min(out_frac);
            }

            let total_opacity = el.opacity as f32 * fade_opacity;
            if total_opacity <= 0.0 {
                continue;
            }

            // Normalized position → pixels (centered)
            let cx = el.x as f32 * width as f32;
            let cy = el.y as f32 * height as f32;

            let el_font = FontSpec {
                size: el.font_size as f32,
                family: &el.font_family,
                weight: el.font_weight as u16,
                style: &el.font_style,
                letter_spacing: 0.0,
            };

            // Measure text width to center it
            let text_width = self.measure_text(&el.text, &el_font);
            let text_left = cx - text_width / 2.0;
            // Offset y by half the font size to center vertically
            let y = cy - el.font_size as f32 / 2.0;

            // Draw outline (8-direction offset)
            if el.outline_width > 0.0 {
                let outline_color = self.make_color(&el.outline_color, total_opacity);
                let ow = el.outline_width as f32;
                for &(dx, dy) in &outline_offsets(ow) {
                    self.draw_text(
                        pixmap,
                        &el.text,
                        text_left + dx,
                        y + dy,
                        &el_font,
                        outline_color,
                        None,
                    );
                }
            }

            // Draw fill
            let fill_color = self.make_color(&el.color, total_opacity);
            self.draw_text(pixmap, &el.text, text_left, y, &el_font, fill_color, None);
        }
    }

    /// Measure the width of text with per-element font settings.
    fn measure_text(&mut self, text: &str, font: &FontSpec) -> f32 {
        let metrics = Metrics::new(font.size, font.size);
        let mut buffer = Buffer::new(&mut self.font_system, metrics);
        let attrs = Attrs::new()
            .family(self.resolve_font_family(font.family))
            .style(style_from_str(font.style))
            .weight(Weight(font.weight));
        buffer.set_text(text, &attrs, Shaping::Advanced, None);
        buffer.shape_until_scroll(&mut self.font_system, false);
        let mut total_width = 0.0f32;
        let mut glyph_count = 0u32;
        for run in buffer.layout_runs() {
            for glyph in run.glyphs.iter() {
                total_width =
                    total_width.max(glyph.x + glyph.w + font.letter_spacing * glyph_count as f32);
                glyph_count += 1;
            }
        }
        total_width
    }

    /// Draw a single line of text with per-element font settings (no Style dependency).
    fn draw_text(
        &mut self,
        pixmap: &mut Pixmap,
        text: &str,
        x: f32,
        y: f32,
        font: &FontSpec,
        color: CColor,
        clip_range: Option<(f32, f32)>,
    ) {
        let metrics = Metrics::new(font.size, font.size);
        let mut buffer = Buffer::new(&mut self.font_system, metrics);
        let attrs = Attrs::new()
            .family(self.resolve_font_family(font.family))
            .style(style_from_str(font.style))
            .weight(Weight(font.weight))
            .color(color);
        buffer.set_text(text, &attrs, Shaping::Advanced, None);
        buffer.shape_until_scroll(&mut self.font_system, false);

        let mut glyph_idx = 0u32;
        for run in buffer.layout_runs() {
            for glyph in run.glyphs.iter() {
                let extra_x = glyph_idx as f32 * font.letter_spacing;
                let physical_glyph = glyph.physical((x + extra_x, y + run.line_y), 1.0);
                glyph_idx += 1;
                let image = self
                    .swash_cache
                    .get_image(&mut self.font_system, physical_glyph.cache_key);
                let Some(image) = image else { continue };

                if image.placement.width == 0 || image.placement.height == 0 {
                    continue;
                }

                let glyph_x = physical_glyph.x + image.placement.left;
                let glyph_y = physical_glyph.y - image.placement.top;

                for gy in 0..image.placement.height as i32 {
                    for gx in 0..image.placement.width as i32 {
                        let px = glyph_x + gx;
                        let py = glyph_y + gy;

                        if px < 0
                            || py < 0
                            || px >= pixmap.width() as i32
                            || py >= pixmap.height() as i32
                        {
                            continue;
                        }

                        if let Some((left, right)) = clip_range
                            && ((px as f32) < left || (px as f32) >= right)
                        {
                            continue;
                        }

                        let src_idx = (gy as u32 * image.placement.width + gx as u32) as usize;
                        let coverage = match image.content {
                            cosmic_text::SwashContent::Mask => {
                                if src_idx < image.data.len() {
                                    image.data[src_idx]
                                } else {
                                    continue;
                                }
                            }
                            cosmic_text::SwashContent::Color => {
                                let base = src_idx * 4;
                                if base + 3 < image.data.len() {
                                    image.data[base + 3]
                                } else {
                                    continue;
                                }
                            }
                            _ => continue,
                        };

                        if coverage == 0 {
                            continue;
                        }

                        let dst_idx = (py as u32 * pixmap.width() + px as u32) as usize * 4;
                        let dst = pixmap.data_mut();

                        let sa = (color.a() as u32 * coverage as u32 / 255).min(255) as u8;
                        let sr = (color.r() as u32 * sa as u32 / 255) as u8;
                        let sg = (color.g() as u32 * sa as u32 / 255) as u8;
                        let sb = (color.b() as u32 * sa as u32 / 255) as u8;
                        let da = dst[dst_idx + 3];
                        let inv_sa = 255 - sa;
                        dst[dst_idx] =
                            sr.saturating_add((dst[dst_idx] as u32 * inv_sa as u32 / 255) as u8);
                        dst[dst_idx + 1] = sg
                            .saturating_add((dst[dst_idx + 1] as u32 * inv_sa as u32 / 255) as u8);
                        dst[dst_idx + 2] = sb
                            .saturating_add((dst[dst_idx + 2] as u32 * inv_sa as u32 / 255) as u8);
                        dst[dst_idx + 3] =
                            sa.saturating_add((da as u32 * inv_sa as u32 / 255) as u8);
                    }
                }
            }
        }
    }

    /// Compute the x-coordinate split point for partial fill.
    fn compute_split_x(
        &mut self,
        text: &str,
        text_left: f32,
        text_width: f32,
        fill: &FillSpec,
        time: f64,
        font: &FontSpec,
    ) -> f32 {
        if let Some(ref words) = fill.words
            && !words.is_empty()
        {
            // Word-level partial fill
            let word_spans: Vec<(usize, usize)> = {
                let mut spans = Vec::new();
                let mut in_word = false;
                let mut start = 0;
                for (i, ch) in text.char_indices() {
                    if ch.is_whitespace() {
                        if in_word {
                            spans.push((start, i));
                            in_word = false;
                        }
                    } else if !in_word {
                        start = i;
                        in_word = true;
                    }
                }
                if in_word {
                    spans.push((start, text.len()));
                }
                spans
            };

            let num_words = words.len().min(word_spans.len());
            let mut split_x = text_left;

            // Glyph positions in the rendered string include one trailing
            // letter-spacing gap per glyph, so prefix/word extents use the
            // advance width (measure_text + ls) to land on glyph boundaries.
            let ls = font.letter_spacing;
            for i in 0..num_words {
                if time < words[i].start {
                    if i > 0 {
                        let prefix = &text[..word_spans[i].0];
                        split_x = text_left + self.measure_text(prefix, font) + ls;
                    }
                    return split_x;
                } else if time < words[i].end {
                    let word_progress = (time - words[i].start) / (words[i].end - words[i].start);
                    let prefix_width = if word_spans[i].0 > 0 {
                        self.measure_text(&text[..word_spans[i].0], font) + ls
                    } else {
                        0.0
                    };
                    let word_text = &text[word_spans[i].0..word_spans[i].1];
                    let word_pixel_width = self.measure_text(word_text, font) + ls;
                    return text_left + prefix_width + word_pixel_width * word_progress as f32;
                } else if i == num_words - 1 {
                    return text_left + text_width;
                }
            }
            return split_x;
        }

        // Line-level linear progress
        let progress = ((time - fill.start_time) / (fill.end_time - fill.start_time)) as f32;
        text_left + text_width * progress
    }

    fn make_color(&self, css_color: &str, opacity: f32) -> CColor {
        let (r, g, b, a) = parse_css_color(css_color);
        CColor::rgba(
            (r * 255.0) as u8,
            (g * 255.0) as u8,
            (b * 255.0) as u8,
            (a * opacity * 255.0) as u8,
        )
    }

    pub fn resolve_font_family<'a>(&self, family_list: &'a str) -> Family<'a> {
        for part in family_list.split(',') {
            let part = part.trim().trim_matches(|c| c == '\'' || c == '"');
            if part.is_empty() {
                continue;
            }
            return match part.to_lowercase().as_str() {
                "serif" => Family::Serif,
                "sans-serif" => Family::SansSerif,
                "monospace" => Family::Monospace,
                "cursive" => Family::Cursive,
                "fantasy" => Family::Fantasy,
                _ => Family::Name(part),
            };
        }
        Family::SansSerif
    }
}

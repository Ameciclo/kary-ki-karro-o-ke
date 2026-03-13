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

use crate::isa::{FillSpec, SlotState, Style, TextAlign, TextElementState, VerticalPosition};
use std::collections::HashMap;

use super::background::parse_css_color;

/// Manages font loading and text measurement/rendering.
pub struct TextRenderer {
    pub font_system: FontSystem,
    pub swash_cache: SwashCache,
}

impl TextRenderer {
    pub fn new() -> Self {
        Self {
            font_system: FontSystem::new(),
            swash_cache: SwashCache::new(),
        }
    }

    /// Measure the pixel width of a string using the current font configuration.
    pub fn measure_text(&mut self, text: &str, style: &Style) -> f32 {
        let metrics = Metrics::new(style.text_size as f32, style.text_size as f32);
        let mut buffer = Buffer::new(&mut self.font_system, metrics);

        let attrs = Attrs::new()
            .family(Family::Name(&style.font_family))
            .weight(Weight(style.font_weight as u16));

        buffer.set_text(&mut self.font_system, text, &attrs, Shaping::Advanced, None);
        buffer.shape_until_scroll(&mut self.font_system, false);

        // Sum the widths of all glyphs in the first (only) line
        let mut width = 0.0f32;
        let letter_spacing = style.letter_spacing as f32;
        let mut glyph_count = 0u32;
        for run in buffer.layout_runs() {
            for glyph in run.glyphs.iter() {
                width = width.max(glyph.x + glyph.w + glyph_count as f32 * letter_spacing);
                glyph_count += 1;
            }
        }
        width
    }

    /// Draw the text overlay for all active slots at the given time.
    pub fn draw_text_overlay(
        &mut self,
        target: &mut Pixmap,
        slots: &[Option<SlotState>],
        slot_count: u32,
        style: &Style,
        time: f64,
        width: u32,
        height: u32,
    ) {
        let active_count = slots.iter().filter(|s| s.is_some()).count();
        if active_count == 0 {
            return;
        }

        let font_size = style.text_size as f32;
        let fade_duration = style.fade_duration;
        let padding = style.padding as f32;
        let line_height = font_size + style.line_spacing as f32;
        let total_height = slot_count as f32 * line_height - style.line_spacing as f32;

        let x_pos = match style.text_align {
            TextAlign::Left => padding,
            TextAlign::Right => width as f32 - padding,
            TextAlign::Center => width as f32 / 2.0,
        };

        let start_y = match style.vertical_position {
            VerticalPosition::Top => padding,
            VerticalPosition::Middle => (height as f32 - total_height) / 2.0,
            VerticalPosition::Bottom => height as f32 - total_height - padding,
        };

        for (i, slot) in slots.iter().enumerate() {
            let Some(slot) = slot else { continue };
            let y = start_y + i as f32 * line_height;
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

            let text_width = self.measure_text(text, style);

            let text_left = match style.text_align {
                TextAlign::Left => x_pos,
                TextAlign::Right => x_pos - text_width,
                TextAlign::Center => x_pos - text_width / 2.0,
            };

            // Draw outline
            if style.outline_width > 0.0 && style.outline_color != "none" {
                let (or, og, ob, oa) = parse_css_color(&style.outline_color);
                let outline_color = CColor::rgba(
                    (or * 255.0) as u8,
                    (og * 255.0) as u8,
                    (ob * 255.0) as u8,
                    (oa * opacity * 255.0) as u8,
                );
                self.draw_text_line(
                    target,
                    text,
                    text_left,
                    y,
                    style,
                    outline_color,
                    width,
                    None,
                );
                // Note: True outline rendering (stroke around glyphs) would require
                // glyph path extraction. For now, we render the text in the outline color
                // offset in multiple directions for a similar effect.
                let ow = style.outline_width as f32;
                for &(dx, dy) in &[
                    (-ow, 0.0),
                    (ow, 0.0),
                    (0.0, -ow),
                    (0.0, ow),
                    (-ow, -ow),
                    (ow, -ow),
                    (-ow, ow),
                    (ow, ow),
                ] {
                    self.draw_text_line(
                        target,
                        text,
                        text_left + dx,
                        y + dy,
                        style,
                        outline_color,
                        width,
                        None,
                    );
                }
            }

            // Draw text fill
            if let Some(ref fill) = slot.fill {
                if time < fill.start_time {
                    // Before start: full dark
                    let color = self.make_color(&slot.dark_text_color, opacity);
                    self.draw_text_line(target, text, text_left, y, style, color, width, None);
                } else if time >= fill.end_time {
                    // After end: full bright
                    let color = self.make_color(&slot.text_color, opacity);
                    self.draw_text_line(target, text, text_left, y, style, color, width, None);
                } else {
                    // Partial fill
                    let split_x =
                        self.compute_split_x(text, text_left, text_width, fill, time, style);

                    // Bright portion (left of split)
                    let bright_color = self.make_color(&slot.text_color, opacity);
                    self.draw_text_line(
                        target,
                        text,
                        text_left,
                        y,
                        style,
                        bright_color,
                        width,
                        Some((text_left, split_x)),
                    );

                    // Dark portion (right of split)
                    let dark_color = self.make_color(&slot.dark_text_color, opacity);
                    self.draw_text_line(
                        target,
                        text,
                        text_left,
                        y,
                        style,
                        dark_color,
                        width,
                        Some((split_x, width as f32)),
                    );
                }
            } else {
                // Untimed/static — use textColor
                let color = self.make_color(&slot.text_color, opacity);
                self.draw_text_line(target, text, text_left, y, style, color, width, None);
            }
        }
    }

    /// Draw all active text elements at the given time.
    pub fn draw_text_elements(
        &mut self,
        target: &mut Pixmap,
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

            // Measure text width to center it
            let text_width = self.measure_element_text(&el.text, el.font_size as f32, &el.font_family, el.font_weight as u16);
            let text_left = cx - text_width / 2.0;
            // Offset y by half the font size to center vertically
            let y = cy - el.font_size as f32 / 2.0;

            // Draw outline (8-direction offset)
            if el.outline_width > 0.0 {
                let (or, og, ob, oa) = parse_css_color(&el.outline_color);
                let outline_color = CColor::rgba(
                    (or * 255.0) as u8,
                    (og * 255.0) as u8,
                    (ob * 255.0) as u8,
                    (oa * total_opacity * 255.0) as u8,
                );
                let ow = el.outline_width as f32;
                for &(dx, dy) in &[
                    (-ow, 0.0_f32), (ow, 0.0), (0.0, -ow), (0.0, ow),
                    (-ow, -ow), (ow, -ow), (-ow, ow), (ow, ow),
                ] {
                    self.draw_element_text_line(
                        target,
                        &el.text,
                        text_left + dx,
                        y + dy,
                        el.font_size as f32,
                        &el.font_family,
                        el.font_weight as u16,
                        outline_color,
                        width,
                    );
                }
            }

            // Draw fill
            let (fr, fg, fb, fa) = parse_css_color(&el.color);
            let fill_color = CColor::rgba(
                (fr * 255.0) as u8,
                (fg * 255.0) as u8,
                (fb * 255.0) as u8,
                (fa * total_opacity * 255.0) as u8,
            );
            self.draw_element_text_line(
                target,
                &el.text,
                text_left,
                y,
                el.font_size as f32,
                &el.font_family,
                el.font_weight as u16,
                fill_color,
                width,
            );
        }
    }

    /// Measure the width of text with per-element font settings.
    fn measure_element_text(&mut self, text: &str, font_size: f32, font_family: &str, font_weight: u16) -> f32 {
        let metrics = Metrics::new(font_size, font_size);
        let mut buffer = Buffer::new(&mut self.font_system, metrics);
        let attrs = Attrs::new()
            .family(Family::Name(font_family))
            .weight(Weight(font_weight));
        buffer.set_text(&mut self.font_system, text, &attrs, Shaping::Advanced, None);
        buffer.shape_until_scroll(&mut self.font_system, false);
        let mut total_width = 0.0f32;
        for run in buffer.layout_runs() {
            for glyph in run.glyphs.iter() {
                total_width = total_width.max(glyph.x + glyph.w);
            }
        }
        total_width
    }

    /// Draw a single line of text with per-element font settings (no Style dependency).
    fn draw_element_text_line(
        &mut self,
        target: &mut Pixmap,
        text: &str,
        x: f32,
        y: f32,
        font_size: f32,
        font_family: &str,
        font_weight: u16,
        color: CColor,
        _canvas_width: u32,
    ) {
        let metrics = Metrics::new(font_size, font_size);
        let mut buffer = Buffer::new(&mut self.font_system, metrics);
        let attrs = Attrs::new()
            .family(Family::Name(font_family))
            .weight(Weight(font_weight))
            .color(color);
        buffer.set_text(&mut self.font_system, text, &attrs, Shaping::Advanced, None);
        buffer.shape_until_scroll(&mut self.font_system, false);

        for run in buffer.layout_runs() {
            for glyph in run.glyphs.iter() {
                let physical_glyph = glyph.physical((x, y + run.line_y), 1.0);
                let image = self.swash_cache.get_image(&mut self.font_system, physical_glyph.cache_key);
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

                        if px < 0 || py < 0 || px >= target.width() as i32 || py >= target.height() as i32 {
                            continue;
                        }

                        let src_idx = (gy as u32 * image.placement.width + gx as u32) as usize;
                        let coverage = match image.content {
                            cosmic_text::SwashContent::Mask => {
                                if src_idx < image.data.len() { image.data[src_idx] } else { continue }
                            }
                            cosmic_text::SwashContent::Color => {
                                let base = src_idx * 4;
                                if base + 3 < image.data.len() { image.data[base + 3] } else { continue }
                            }
                            _ => continue,
                        };

                        if coverage == 0 { continue; }

                        let dst_idx = (py as u32 * target.width() + px as u32) as usize * 4;
                        let dst = target.data_mut();

                        let sa = (color.a() as u32 * coverage as u32 / 255).min(255) as u8;
                        let sr = (color.r() as u32 * sa as u32 / 255) as u8;
                        let sg = (color.g() as u32 * sa as u32 / 255) as u8;
                        let sb = (color.b() as u32 * sa as u32 / 255) as u8;
                        let da = dst[dst_idx + 3];
                        let inv_sa = 255 - sa;
                        dst[dst_idx] = sr.saturating_add((dst[dst_idx] as u32 * inv_sa as u32 / 255) as u8);
                        dst[dst_idx + 1] = sg.saturating_add((dst[dst_idx + 1] as u32 * inv_sa as u32 / 255) as u8);
                        dst[dst_idx + 2] = sb.saturating_add((dst[dst_idx + 2] as u32 * inv_sa as u32 / 255) as u8);
                        dst[dst_idx + 3] = sa.saturating_add((da as u32 * inv_sa as u32 / 255) as u8);
                    }
                }
            }
        }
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

    /// Compute the x-coordinate split point for partial fill.
    fn compute_split_x(
        &mut self,
        text: &str,
        text_left: f32,
        text_width: f32,
        fill: &FillSpec,
        time: f64,
        style: &Style,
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

            for i in 0..num_words {
                if time < words[i].start {
                    if i > 0 {
                        let prefix = &text[..word_spans[i].0];
                        split_x = text_left + self.measure_text(prefix, style);
                    }
                    return split_x;
                } else if time < words[i].end {
                    let word_progress = (time - words[i].start) / (words[i].end - words[i].start);
                    let prefix_width = if word_spans[i].0 > 0 {
                        self.measure_text(&text[..word_spans[i].0], style)
                    } else {
                        0.0
                    };
                    let word_text = &text[word_spans[i].0..word_spans[i].1];
                    let word_pixel_width = self.measure_text(word_text, style);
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

    /// Draw a single line of text, optionally clipped to a horizontal range.
    /// `clip_range` is (left, right) in pixel coordinates — if Some, only pixels
    /// within that x range are drawn.
    fn draw_text_line(
        &mut self,
        target: &mut Pixmap,
        text: &str,
        x: f32,
        y: f32,
        style: &Style,
        color: CColor,
        _canvas_width: u32,
        clip_range: Option<(f32, f32)>,
    ) {
        let metrics = Metrics::new(style.text_size as f32, style.text_size as f32);
        let mut buffer = Buffer::new(&mut self.font_system, metrics);

        let attrs = Attrs::new()
            .family(Family::Name(&style.font_family))
            .weight(Weight(style.font_weight as u16))
            .color(color);

        buffer.set_text(&mut self.font_system, text, &attrs, Shaping::Advanced, None);
        buffer.shape_until_scroll(&mut self.font_system, false);

        let letter_spacing = style.letter_spacing as f32;
        let mut glyph_idx = 0u32;

        for run in buffer.layout_runs() {
            for glyph in run.glyphs.iter() {
                let extra_x = glyph_idx as f32 * letter_spacing;
                // run.line_y positions the baseline within the buffer's coordinate space
                // (includes centering offset + ascent). Adding it to our screen-space y
                // matches Canvas textBaseline='top' behavior.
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
                            || px >= target.width() as i32
                            || py >= target.height() as i32
                        {
                            continue;
                        }

                        // Check clip range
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

                        let dst_idx = (py as u32 * target.width() + px as u32) as usize * 4;
                        let dst = target.data_mut();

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
}

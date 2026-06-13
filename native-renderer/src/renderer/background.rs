// ---------------------------------------------------------------------------
// Background renderer — draws color, gradient, image, and video layers
// onto a tiny-skia Pixmap, mirroring the TypeScript ExportRenderer's
// drawBackground() logic.
// ---------------------------------------------------------------------------

use crate::isa::{BackdropBlurMode, BgLayerDef};
use csscolorparser::Color;
use rayon::prelude::*;
use std::collections::{HashMap, HashSet};
use tiny_skia::{
    GradientStop, LinearGradient, Paint, Pixmap, PixmapPaint, PixmapRef, SpreadMode, Transform,
};

/// Parse a CSS color string into RGBA components (0.0–1.0).
pub fn parse_css_color(s: &str) -> (f32, f32, f32, f32) {
    match s.parse::<Color>() {
        Ok(c) => {
            let [r, g, b, a] = c.to_array();
            (r, g, b, a)
        }
        Err(_) => (0.0, 0.0, 0.0, 1.0),
    }
}

/// Convert an RGBA color tuple to a tiny-skia Color.
fn to_skia_color(r: f32, g: f32, b: f32, a: f32) -> tiny_skia::Color {
    tiny_skia::Color::from_rgba(r, g, b, a).unwrap_or(tiny_skia::Color::BLACK)
}

/// Draw all background layers onto the target pixmap.
pub fn draw_background(
    target: &mut Pixmap,
    layers: &[BgLayerDef],
    images: &HashMap<String, Pixmap>,
    video_frames: &HashMap<String, Pixmap>,
    hidden_videos: &HashSet<String>,
    width: u32,
    height: u32,
    blur_bufs: &mut BlurBuffers,
) {
    // Clear to transparent first, then draw layers
    target.fill(tiny_skia::Color::TRANSPARENT);

    if layers.is_empty() {
        target.fill(tiny_skia::Color::BLACK);
        return;
    }

    for (layer_idx, layer) in layers.iter().enumerate() {
        match layer {
            BgLayerDef::Color {
                color,
                opacity,
                backdrop_blur,
                backdrop_blur_mode,
            } => {
                if *backdrop_blur > 0.0 {
                    let color_clone = color.clone();
                    let op = *opacity;
                    apply_backdrop_blur(
                        target,
                        *backdrop_blur,
                        *backdrop_blur_mode,
                        width,
                        height,
                        blur_bufs,
                        layer_idx,
                        |mask, w, h| {
                            let (r, g, b, a) = parse_css_color(&color_clone);
                            let c = to_skia_color(r, g, b, a * op as f32);
                            let rect =
                                tiny_skia::Rect::from_xywh(0.0, 0.0, w as f32, h as f32).unwrap();
                            let mut paint = Paint::default();
                            paint.set_color(c);
                            paint.anti_alias = false;
                            mask.fill_rect(rect, &paint, Transform::identity(), None);
                        },
                    );
                }
                draw_color_layer(target, color, *opacity, width, height);
            }
            BgLayerDef::Gradient {
                color1,
                color2,
                direction,
                stop1,
                stop2,
                opacity,
                backdrop_blur,
                backdrop_blur_mode,
            } => {
                if *backdrop_blur > 0.0 {
                    let c1 = color1.clone();
                    let c2 = color2.clone();
                    let dir = *direction;
                    let s1 = *stop1;
                    let s2 = *stop2;
                    let op = *opacity;
                    apply_backdrop_blur(
                        target,
                        *backdrop_blur,
                        *backdrop_blur_mode,
                        width,
                        height,
                        blur_bufs,
                        layer_idx,
                        |mask, w, h| {
                            draw_gradient_layer(mask, &c1, &c2, dir, s1, s2, op, w, h);
                        },
                    );
                }
                draw_gradient_layer(
                    target, color1, color2, *direction, *stop1, *stop2, *opacity, width, height,
                );
            }
            BgLayerDef::Image {
                media_ref,
                opacity,
                scale,
                x,
                y,
                rotation,
            } => {
                if let Some(img) = images.get(media_ref) {
                    draw_image_layer(
                        target,
                        img.as_ref(),
                        *opacity,
                        *scale,
                        *x,
                        *y,
                        *rotation,
                        width,
                        height,
                    );
                }
            }
            BgLayerDef::Video {
                media_ref, opacity, ..
            } => {
                if !hidden_videos.contains(media_ref)
                    && let Some(frame) = video_frames.get(media_ref)
                {
                    draw_video_layer(target, frame.as_ref(), *opacity, width, height);
                }
            }
        }
    }
}

fn draw_color_layer(target: &mut Pixmap, color: &str, opacity: f64, width: u32, height: u32) {
    let (r, g, b, a) = parse_css_color(color);
    let c = to_skia_color(r, g, b, a * opacity as f32);

    let rect = tiny_skia::Rect::from_xywh(0.0, 0.0, width as f32, height as f32).unwrap();
    let mut paint = Paint::default();
    paint.set_color(c);
    paint.anti_alias = false;
    target.fill_rect(rect, &paint, Transform::identity(), None);
}

fn draw_gradient_layer(
    target: &mut Pixmap,
    color1: &str,
    color2: &str,
    direction: f64,
    stop1: f64,
    stop2: f64,
    opacity: f64,
    width: u32,
    height: u32,
) {
    let (r1, g1, b1, a1) = parse_css_color(color1);
    let (r2, g2, b2, a2) = parse_css_color(color2);

    let w = width as f32;
    let h = height as f32;

    // Same angle math as TypeScript renderer
    let rad = ((direction as f32 - 90.0) * std::f32::consts::PI) / 180.0;
    let cx = w / 2.0;
    let cy = h / 2.0;
    let len = (w * w + h * h).sqrt() / 2.0;
    let x0 = cx - rad.cos() * len;
    let y0 = cy - rad.sin() * len;
    let x1 = cx + rad.cos() * len;
    let y1 = cy + rad.sin() * len;

    let c1 = to_skia_color(r1, g1, b1, a1 * opacity as f32);
    let c2 = to_skia_color(r2, g2, b2, a2 * opacity as f32);

    let stops = vec![
        GradientStop::new(stop1 as f32, c1),
        GradientStop::new(stop2 as f32, c2),
    ];

    if let Some(gradient) = LinearGradient::new(
        tiny_skia::Point::from_xy(x0, y0),
        tiny_skia::Point::from_xy(x1, y1),
        stops,
        SpreadMode::Pad,
        Transform::identity(),
    ) {
        let paint = Paint {
            shader: gradient,
            anti_alias: false,
            ..Default::default()
        };

        let rect = tiny_skia::Rect::from_xywh(0.0, 0.0, w, h).unwrap();
        target.fill_rect(rect, &paint, Transform::identity(), None);
    }
}

fn draw_video_layer(
    target: &mut Pixmap,
    frame: PixmapRef<'_>,
    opacity: f64,
    width: u32,
    height: u32,
) {
    // Fast path: frame already at target resolution (common — FFmpeg decodes to target size)
    if frame.width() == width && frame.height() == height {
        let target_data = target.data_mut();
        let frame_data = frame.data();

        if opacity >= 1.0 {
            // Full opacity — direct memcpy
            target_data.copy_from_slice(frame_data);
        } else {
            // Alpha blend with uniform opacity — parallel across rows
            let alpha = (opacity * 255.0) as u32;
            let inv = 255 - alpha;
            let row_bytes = width as usize * 4;

            target_data
                .par_chunks_mut(row_bytes)
                .enumerate()
                .for_each(|(y, target_row)| {
                    let src_start = y * row_bytes;
                    let src_row = &frame_data[src_start..src_start + row_bytes];
                    let mut i = 0;
                    while i < row_bytes {
                        target_row[i] =
                            ((src_row[i] as u32 * alpha + target_row[i] as u32 * inv) / 255) as u8;
                        target_row[i + 1] = ((src_row[i + 1] as u32 * alpha
                            + target_row[i + 1] as u32 * inv)
                            / 255) as u8;
                        target_row[i + 2] = ((src_row[i + 2] as u32 * alpha
                            + target_row[i + 2] as u32 * inv)
                            / 255) as u8;
                        target_row[i + 3] = ((src_row[i + 3] as u32 * alpha
                            + target_row[i + 3] as u32 * inv)
                            / 255) as u8;
                        i += 4;
                    }
                });
        }
        return;
    }

    // Fallback: cover-fit scaling via tiny-skia
    let vw = frame.width() as f32;
    let vh = frame.height() as f32;
    let w = width as f32;
    let h = height as f32;
    let scale_factor = (w / vw).max(h / vh);
    let dw = vw * scale_factor;
    let dh = vh * scale_factor;
    let dx = (w - dw) / 2.0;
    let dy = (h - dh) / 2.0;

    let paint = PixmapPaint {
        opacity: opacity as f32,
        ..Default::default()
    };

    let transform = Transform::from_scale(dw / vw, dh / vh).post_translate(dx, dy);
    target.draw_pixmap(0, 0, frame, &paint, transform, None);
}

fn draw_image_layer(
    target: &mut Pixmap,
    img: PixmapRef<'_>,
    opacity: f64,
    scale: f64,
    x: f64,
    y: f64,
    rotation: f64,
    width: u32,
    height: u32,
) {
    let w = width as f32;
    let h = height as f32;
    let img_w = img.width() as f32;
    let img_h = img.height() as f32;

    let draw_w = w * scale as f32;
    let draw_h = (img_h / img_w) * draw_w;

    let paint = PixmapPaint {
        opacity: opacity as f32,
        ..Default::default()
    };

    // Transform: translate to center + offset, rotate, then draw centered
    let mut transform = Transform::identity();
    transform = transform.post_translate(w / 2.0 + x as f32, h / 2.0 + y as f32);
    if rotation != 0.0 {
        transform = transform.post_concat(Transform::from_rotate(rotation as f32));
    }
    transform = transform.post_translate(-draw_w / 2.0, -draw_h / 2.0);
    transform = transform.post_concat(Transform::from_scale(draw_w / img_w, draw_h / img_h));

    target.draw_pixmap(0, 0, img, &paint, transform, None);
}

// ---------------------------------------------------------------------------
// Backdrop blur — fast 3-pass box blur at half resolution.
//
// A 3-pass box blur closely approximates a Gaussian (central limit theorem).
// Each box pass uses an O(1) sliding-window accumulator, so total cost is
// O(pixels) regardless of blur radius.
//
// Performance features:
// - Blur runs at half resolution (4x fewer pixels)
// - Reusable buffers (no allocations per frame)
// - Rayon parallel rows/columns for blur passes
// - Fast path: solid-color masks skip the mask pixmap entirely
// ---------------------------------------------------------------------------

/// Reusable buffers for backdrop blur to avoid per-frame allocations.
pub struct BlurBuffers {
    small_w: u32,
    small_h: u32,
    /// Downscaled snapshot of the composited content
    small: Vec<u8>,
    /// Temp buffer for blur passes
    temp: Vec<u8>,
    /// Cached masks keyed by layer index (rendered once, reused every frame)
    cached_masks: HashMap<usize, Vec<u8>>,
    /// First row with non-zero alpha in each cached mask (skip transparent rows)
    mask_first_row: HashMap<usize, u32>,
    cached_w: u32,
    cached_h: u32,
}

impl BlurBuffers {
    pub fn new() -> Self {
        Self {
            small_w: 0,
            small_h: 0,
            small: Vec::new(),
            temp: Vec::new(),
            cached_masks: HashMap::new(),
            mask_first_row: HashMap::new(),
            cached_w: 0,
            cached_h: 0,
        }
    }

    /// Ensure blur buffers are allocated for the given downscaled dimensions.
    fn ensure(&mut self, small_w: u32, small_h: u32, full_w: u32, full_h: u32) {
        if self.small_w != small_w || self.small_h != small_h {
            self.small_w = small_w;
            self.small_h = small_h;
            let size = (small_w * small_h * 4) as usize;
            self.small.resize(size, 0);
            self.temp.resize(size, 0);
        }
        if self.cached_w != full_w || self.cached_h != full_h {
            self.cached_w = full_w;
            self.cached_h = full_h;
            self.cached_masks.clear();
            self.mask_first_row.clear();
        }
    }
}

/// Apply backdrop blur to the target, masked by the overlay shape.
///
/// Strategy:
/// 1. Downscale current composited content to quarter resolution
/// 2. Apply 3-pass box blur at the scaled radius (rayon parallel)
/// 3. Use cached mask (rendered once, reused every frame)
/// 4. Composite blurred content through the mask back onto the target
pub fn apply_backdrop_blur(
    target: &mut Pixmap,
    blur_radius: f64,
    mask_mode: BackdropBlurMode,
    width: u32,
    height: u32,
    bufs: &mut BlurBuffers,
    layer_idx: usize,
    draw_mask: impl FnOnce(&mut Pixmap, u32, u32),
) {
    if blur_radius <= 0.0 {
        return;
    }

    // Quarter resolution — blur is inherently low-frequency, so lower res is fine
    let scale = 4u32;
    let small_w = width / scale;
    let small_h = height / scale;
    let small_radius = (blur_radius / scale as f64).round().max(1.0) as u32;

    bufs.ensure(small_w, small_h, width, height);

    // 1. Downscale target to quarter resolution
    downscale_nx(
        target.data(),
        width,
        height,
        &mut bufs.small,
        small_w,
        small_h,
        scale,
    );

    // 2. Three-pass box blur at quarter resolution
    box_blur_3pass(
        &mut bufs.small,
        &mut bufs.temp,
        small_w as usize,
        small_h as usize,
        small_radius,
    );

    // 3. Get or create cached mask + compute first opaque row
    if !bufs.cached_masks.contains_key(&layer_idx) {
        let mut mask = Pixmap::new(width, height).unwrap();
        match mask_mode {
            // 'screen' blurs the whole frame: opaque mask everywhere.
            BackdropBlurMode::Screen => mask.fill(tiny_skia::Color::WHITE),
            // 'alpha' masks the blurred backdrop by the layer's own shape/alpha.
            BackdropBlurMode::Alpha => draw_mask(&mut mask, width, height),
        }
        let mask_bytes = mask.take();

        // Scan for first row with any non-zero alpha
        let row_bytes = width as usize * 4;
        let mut first_row = height;
        'outer: for y in 0..height {
            let row_start = y as usize * row_bytes;
            for x in 0..width as usize {
                if mask_bytes[row_start + x * 4 + 3] != 0 {
                    first_row = y;
                    break 'outer;
                }
            }
        }

        bufs.mask_first_row.insert(layer_idx, first_row);
        bufs.cached_masks.insert(layer_idx, mask_bytes);
    }
    let mask_data = &bufs.cached_masks[&layer_idx];
    let first_row = bufs.mask_first_row[&layer_idx];

    // 4. Upscale blurred content and composite through mask (parallel rows)
    let target_data = target.data_mut();
    let small_data = &bufs.small;
    let row_bytes = width as usize * 4;

    // Skip fully transparent rows, then parallelize across visible rows
    let visible_start = first_row as usize * row_bytes;
    target_data[visible_start..]
        .par_chunks_mut(row_bytes)
        .enumerate()
        .for_each(|(row_offset, target_row)| {
            let y = first_row + row_offset as u32;
            if y >= height {
                return;
            }
            let sy = (y / scale).min(small_h - 1);
            let small_row_start = (sy * small_w) as usize * 4;
            let mask_row_start = y as usize * row_bytes;

            for x in 0..width as usize {
                let tx = x * 4;
                let mask_alpha = mask_data[mask_row_start + tx + 3];
                if mask_alpha == 0 {
                    continue;
                }

                let sx = (x as u32 / scale).min(small_w - 1);
                let si = small_row_start + sx as usize * 4;

                if mask_alpha == 255 {
                    target_row[tx] = small_data[si];
                    target_row[tx + 1] = small_data[si + 1];
                    target_row[tx + 2] = small_data[si + 2];
                    target_row[tx + 3] = small_data[si + 3];
                } else {
                    let ma = mask_alpha as u32;
                    let inv = 255 - ma;
                    target_row[tx] =
                        ((small_data[si] as u32 * ma + target_row[tx] as u32 * inv) / 255) as u8;
                    target_row[tx + 1] = ((small_data[si + 1] as u32 * ma
                        + target_row[tx + 1] as u32 * inv)
                        / 255) as u8;
                    target_row[tx + 2] = ((small_data[si + 2] as u32 * ma
                        + target_row[tx + 2] as u32 * inv)
                        / 255) as u8;
                    target_row[tx + 3] = ((small_data[si + 3] as u32 * ma
                        + target_row[tx + 3] as u32 * inv)
                        / 255) as u8;
                }
            }
        });
}

/// Downscale RGBA data by Nx using a box average of N×N pixels.
/// Parallelized across output rows.
fn downscale_nx(
    src: &[u8],
    src_w: u32,
    src_h: u32,
    dst: &mut [u8],
    dst_w: u32,
    dst_h: u32,
    scale: u32,
) {
    let count = scale * scale;
    let dst_row_bytes = dst_w as usize * 4;

    dst.par_chunks_mut(dst_row_bytes)
        .enumerate()
        .for_each(|(y, dst_row)| {
            let y = y as u32;
            if y >= dst_h {
                return;
            }
            for x in 0..dst_w {
                let mut r: u32 = 0;
                let mut g: u32 = 0;
                let mut b: u32 = 0;
                let mut a: u32 = 0;
                for dy in 0..scale {
                    let sy = (y * scale + dy).min(src_h - 1);
                    for dx in 0..scale {
                        let sx = (x * scale + dx).min(src_w - 1);
                        let i = (sy * src_w + sx) as usize * 4;
                        r += src[i] as u32;
                        g += src[i + 1] as u32;
                        b += src[i + 2] as u32;
                        a += src[i + 3] as u32;
                    }
                }
                let di = x as usize * 4;
                dst_row[di] = (r / count) as u8;
                dst_row[di + 1] = (g / count) as u8;
                dst_row[di + 2] = (b / count) as u8;
                dst_row[di + 3] = (a / count) as u8;
            }
        });
}

/// Three-pass box blur (closely approximates Gaussian).
/// Uses O(1) sliding-window accumulators per pixel.
/// Horizontal passes parallelized with rayon across rows.
fn box_blur_3pass(data: &mut [u8], temp: &mut [u8], w: usize, h: usize, radius: u32) {
    if radius == 0 {
        return;
    }
    let (r1, r2, r3) = boxes_for_gauss(radius);

    // Each pair: H writes data→temp, V writes temp→data → result lands in data
    box_blur_h_par(data, temp, w, h, r1);
    box_blur_v(temp, data, w, h, r1);
    box_blur_h_par(data, temp, w, h, r2);
    box_blur_v(temp, data, w, h, r2);
    box_blur_h_par(data, temp, w, h, r3);
    box_blur_v(temp, data, w, h, r3);
}

/// Compute three box blur radii that approximate a Gaussian of the given radius.
fn boxes_for_gauss(sigma: u32) -> (usize, usize, usize) {
    let s = sigma as f64;
    let w_ideal = ((12.0 * s * s + 1.0).sqrt()).floor() as usize;
    let w = if w_ideal.is_multiple_of(2) {
        w_ideal + 1
    } else {
        w_ideal
    };
    let r = w / 2;
    (r, r, r)
}

/// Horizontal box blur — rayon-parallel across rows.
fn box_blur_h_par(src: &[u8], dst: &mut [u8], w: usize, h: usize, r: usize) {
    let diam = (2 * r + 1) as u32;
    let row_bytes = w * 4;

    // Split src and dst into row chunks and process in parallel
    let src_rows: Vec<&[u8]> = src.chunks(row_bytes).collect();
    dst.par_chunks_mut(row_bytes)
        .enumerate()
        .for_each(|(y, dst_row)| {
            if y >= h {
                return;
            }
            let src_row = src_rows[y];
            let mut sr: u32 = 0;
            let mut sg: u32 = 0;
            let mut sb: u32 = 0;
            let mut sa: u32 = 0;

            // Seed with left edge clamped
            sr += src_row[0] as u32 * (r + 1) as u32;
            sg += src_row[1] as u32 * (r + 1) as u32;
            sb += src_row[2] as u32 * (r + 1) as u32;
            sa += src_row[3] as u32 * (r + 1) as u32;
            for i in 1..=r {
                let idx = i.min(w - 1) * 4;
                sr += src_row[idx] as u32;
                sg += src_row[idx + 1] as u32;
                sb += src_row[idx + 2] as u32;
                sa += src_row[idx + 3] as u32;
            }

            for x in 0..w {
                let out = x * 4;
                dst_row[out] = (sr / diam) as u8;
                dst_row[out + 1] = (sg / diam) as u8;
                dst_row[out + 2] = (sb / diam) as u8;
                dst_row[out + 3] = (sa / diam) as u8;

                let add_x = (x + r + 1).min(w - 1);
                let rem_x = x.saturating_sub(r);
                let ai = add_x * 4;
                let ri = rem_x * 4;
                sr += src_row[ai] as u32;
                sr -= src_row[ri] as u32;
                sg += src_row[ai + 1] as u32;
                sg -= src_row[ri + 1] as u32;
                sb += src_row[ai + 2] as u32;
                sb -= src_row[ri + 2] as u32;
                sa += src_row[ai + 3] as u32;
                sa -= src_row[ri + 3] as u32;
            }
        });
}

/// Vertical box blur with O(1) sliding window (edge-clamped).
/// Parallelized across column groups — at quarter-res the data fits in cache.
fn box_blur_v(src: &[u8], dst: &mut [u8], w: usize, h: usize, r: usize) {
    let diam = (2 * r + 1) as u32;
    let stride = w * 4;

    // Process groups of 4 columns together for better cache locality
    // Each thread handles a contiguous group of columns
    let num_groups = w.div_ceil(4);
    let src_shared = src; // immutable shared reference

    let dst_len = dst.len();

    // SAFETY: Each thread writes to non-overlapping column offsets (y*stride + x*4),
    // so there are no data races. We use usize to bypass the *mut u8 Sync issue.
    let dst_addr = dst.as_mut_ptr() as usize;

    (0..num_groups).into_par_iter().for_each(|group| {
        let x_start = group * 4;
        let x_end = (x_start + 4).min(w);
        let dst_ptr = dst_addr as *mut u8;

        for x in x_start..x_end {
            let mut sr: u32 = 0;
            let mut sg: u32 = 0;
            let mut sb: u32 = 0;
            let mut sa: u32 = 0;

            let first = x * 4;
            sr += src_shared[first] as u32 * (r + 1) as u32;
            sg += src_shared[first + 1] as u32 * (r + 1) as u32;
            sb += src_shared[first + 2] as u32 * (r + 1) as u32;
            sa += src_shared[first + 3] as u32 * (r + 1) as u32;
            for i in 1..=r {
                let idx = i.min(h - 1) * stride + x * 4;
                sr += src_shared[idx] as u32;
                sg += src_shared[idx + 1] as u32;
                sb += src_shared[idx + 2] as u32;
                sa += src_shared[idx + 3] as u32;
            }

            for y in 0..h {
                let out = y * stride + x * 4;
                debug_assert!(out + 3 < dst_len);
                // SAFETY: each column x writes to unique offsets (y*stride + x*4 .. +3),
                // and different threads handle non-overlapping column ranges.
                unsafe {
                    *dst_ptr.add(out) = (sr / diam) as u8;
                    *dst_ptr.add(out + 1) = (sg / diam) as u8;
                    *dst_ptr.add(out + 2) = (sb / diam) as u8;
                    *dst_ptr.add(out + 3) = (sa / diam) as u8;
                }

                let add_y = (y + r + 1).min(h - 1);
                let rem_y = y.saturating_sub(r);
                let ai = add_y * stride + x * 4;
                let ri = rem_y * stride + x * 4;
                sr += src_shared[ai] as u32;
                sr -= src_shared[ri] as u32;
                sg += src_shared[ai + 1] as u32;
                sg -= src_shared[ri + 1] as u32;
                sb += src_shared[ai + 2] as u32;
                sb -= src_shared[ri + 2] as u32;
                sa += src_shared[ai + 3] as u32;
                sa -= src_shared[ri + 3] as u32;
            }
        }
    });
}

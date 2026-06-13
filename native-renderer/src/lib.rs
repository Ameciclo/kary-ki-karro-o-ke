// ---------------------------------------------------------------------------
// kary-render library — the render pipeline shared by the CLI and the daemon.
//
// `run_render` is the single entry point: it consumes a loaded Bundle, renders
// every frame, encodes via FFmpeg, muxes audio, and writes the output file.
// Progress is reported through a caller-supplied callback so the CLI can print
// a live line while the daemon forwards structured events over WebSocket.
// ---------------------------------------------------------------------------

#![allow(
    non_camel_case_types,
    clippy::too_many_arguments,
    clippy::upper_case_acronyms
)]

pub mod bundle;
pub mod ffmpeg;
pub mod isa;
pub mod renderer;
pub mod server;

use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Instant;

use anyhow::{Context, Result};
use tiny_skia::Pixmap;

use bundle::Bundle;
use ffmpeg::decode::{StreamingVideoDecoder, ThreadedVideoDecoder};
use ffmpeg::encode::{
    EncodeConfig, Encoder, detect_best_auto_encoder, detect_best_av1_encoder, mux_audio,
    parse_encoder_kind,
};
use isa::{BgLayerDef, Program, SetupInstr, TimedInstr};
use renderer::Renderer;

use crate::ffmpeg::encode::detect_best_h264_encoder;

/// Coarse render phase, mirrored by the web export progress UI.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Phase {
    Preparing,
    Rendering,
    Encoding,
}

impl Phase {
    pub fn as_str(self) -> &'static str {
        match self {
            Phase::Preparing => "preparing",
            Phase::Rendering => "rendering",
            Phase::Encoding => "encoding",
        }
    }
}

/// A single progress sample handed to the caller's callback.
#[derive(Clone, Debug)]
pub struct RenderProgress {
    pub phase: Phase,
    pub current_frame: u64,
    pub total_frames: u64,
    pub elapsed_ms: u64,
    pub eta_ms: u64,
}

/// Encoding knobs shared by the CLI flags and the daemon's query params.
#[derive(Clone, Debug)]
pub struct RenderOptions {
    /// Frames per second; overrides the value baked into the program.
    pub fps: Option<u32>,
    pub crf: u32,
    pub preset: String,
    pub pix_fmt: String,
    pub encoder: String,
    /// Output resolution scale factor (1.0 = native).
    pub scale: f64,
}

impl Default for RenderOptions {
    fn default() -> Self {
        Self {
            fps: None,
            crf: 18,
            preset: "slow".to_string(),
            pix_fmt: "yuv444p".to_string(),
            encoder: "auto".to_string(),
            scale: 1.0,
        }
    }
}

fn even(x: f64) -> u32 {
    let n = x.round() as u32;
    if n.is_multiple_of(2) { n } else { n + 1 }
}

fn apply_scale(program: &mut Program, scale: f64) {
    for instr in &mut program.setup {
        match instr {
            SetupInstr::SETUP {
                width,
                height,
                style,
                ..
            } => {
                *width = even(*width as f64 * scale);
                *height = even(*height as f64 * scale);
                style.text_size *= scale;
                style.outline_width *= scale;
                style.padding *= scale;
                style.letter_spacing *= scale;
                style.line_spacing *= scale;
                style.ruby_outline_width *= scale;
                style.ruby_gap *= scale;
                style.tr_outline_width *= scale;
                style.tr_gap *= scale;
            }
            SetupInstr::BG_LAYER { layer } => match layer {
                BgLayerDef::Color { backdrop_blur, .. } => *backdrop_blur *= scale,
                BgLayerDef::Gradient { backdrop_blur, .. } => *backdrop_blur *= scale,
                BgLayerDef::Image { x, y, .. } => {
                    *x *= scale;
                    *y *= scale;
                }
                BgLayerDef::Video { .. } => {}
            },
            SetupInstr::AUDIO { .. } | SetupInstr::FONT { .. } => {}
        }
    }

    for instr in &mut program.events {
        match instr {
            TimedInstr::DRAW { y, height, .. } => {
                *y *= scale;
                *height *= scale;
            }
            TimedInstr::TEXT_DRAW {
                font_size,
                outline_width,
                ..
            } => {
                *font_size *= scale;
                *outline_width *= scale;
            }
            TimedInstr::UNDRAW { .. }
            | TimedInstr::SEGMENT_START { .. }
            | TimedInstr::SEGMENT_CLEAR { .. }
            | TimedInstr::END { .. }
            | TimedInstr::TEXT_UNDRAW { .. }
            | TimedInstr::WIDGET_DRAW { .. }
            | TimedInstr::WIDGET_UNDRAW { .. } => {}
        }
    }
}

/// Render a loaded bundle to `out_path` using `opts`.
///
/// `progress` is invoked with `Phase::Preparing` once before the frame loop,
/// once per rendered frame with `Phase::Rendering`, and once with
/// `Phase::Encoding` while finalizing/muxing. `cancel` is polled each frame; if
/// it flips to `true` the render aborts and the function returns an error.
pub fn run_render(
    mut bundle: Bundle,
    out_path: &Path,
    opts: &RenderOptions,
    progress: &mut dyn FnMut(RenderProgress),
    cancel: &AtomicBool,
) -> Result<()> {
    if opts.scale <= 0.0 {
        anyhow::bail!("scale must be > 0 (got {})", opts.scale);
    }

    if (opts.scale - 1.0).abs() > f64::EPSILON {
        apply_scale(&mut bundle.program, opts.scale);
    }

    // Extract setup info
    let (mut width, mut height, mut fps, mut duration) = (1920u32, 1080u32, 30u32, 0.0f64);
    for instr in &bundle.program.setup {
        if let SetupInstr::SETUP {
            width: w,
            height: h,
            fps: f,
            duration: d,
            ..
        } = instr
        {
            width = *w;
            height = *h;
            fps = *f;
            duration = *d;
        }
    }

    if let Some(f) = opts.fps {
        fps = f;
    }

    let total_frames = (duration * fps as f64).ceil() as u64;
    eprintln!(
        "Resolution: {width}x{height}, FPS: {fps}, Duration: {duration:.1}s, Total frames: {total_frames}"
    );

    progress(RenderProgress {
        phase: Phase::Preparing,
        current_frame: 0,
        total_frames,
        elapsed_ms: 0,
        eta_ms: 0,
    });

    // Decode image media files
    eprintln!("Decoding images...");
    let mut images: HashMap<String, Pixmap> = HashMap::new();
    // Collect video layer refs and their volume/startTime for audio extraction
    let mut video_layers: Vec<(String, f64, f64)> = Vec::new(); // (mediaRef, volume, startTime)
    let mut audio_refs: Vec<(String, f64)> = Vec::new();

    for instr in &bundle.program.setup {
        match instr {
            SetupInstr::BG_LAYER { layer } => match layer {
                BgLayerDef::Image { media_ref, .. } => {
                    if let Some(data) = bundle.media.get(media_ref) {
                        let img = image::load_from_memory(data)
                            .with_context(|| format!("Failed to decode image {media_ref}"))?;
                        let rgba = img.to_rgba8();
                        let mut pixmap = Pixmap::new(rgba.width(), rgba.height())
                            .context("Failed to create pixmap for image")?;
                        pixmap.data_mut().copy_from_slice(&rgba);
                        images.insert(media_ref.clone(), pixmap);
                    }
                }
                BgLayerDef::Video {
                    media_ref,
                    volume,
                    start_time,
                    ..
                } => {
                    video_layers.push((media_ref.clone(), *volume, *start_time));
                }
                _ => {}
            },
            SetupInstr::AUDIO {
                media_ref, volume, ..
            } => {
                audio_refs.push((media_ref.clone(), *volume));
            }
            _ => {}
        }
    }

    // Create renderer
    let mut renderer = Renderer::new(&bundle.program, images);

    // Create streaming video decoders (one per video layer)
    eprintln!("Opening video streams...");
    // (mediaRef, decoder, hasFrame, startTime)
    let mut video_decoders: Vec<(String, ThreadedVideoDecoder, bool, f64)> = Vec::new();
    for (vref, _volume, start_time) in &video_layers {
        if let Some(data) = bundle.media.get(vref) {
            let decoder = StreamingVideoDecoder::new(data, width, height, fps)?;
            let threaded = decoder.into_threaded(2); // buffer 2 frames ahead
            renderer.ensure_video_frame(vref.clone(), width, height);
            video_decoders.push((vref.clone(), threaded, false, *start_time));
        }
    }

    // Set up encoder
    let video_only_path =
        if !audio_refs.is_empty() || video_layers.iter().any(|(_, vol, _)| *vol > 0.0) {
            // Use temp file for video-only, then mux audio
            let temp = std::env::temp_dir().join(format!("kary-video-{}.mp4", std::process::id()));
            temp.to_string_lossy().into_owned()
        } else {
            out_path.to_string_lossy().into_owned()
        };

    // Detect video encoder
    let (parsed_kind, is_auto) = parse_encoder_kind(&opts.encoder);
    let encoder_kind = parsed_kind.unwrap_or_else(|| {
        if is_auto {
            if opts.encoder.contains("av1") {
                eprintln!("Auto-detecting AV1 encoder...");
                detect_best_av1_encoder()
            } else {
                eprintln!("Auto-detecting H.264 encoder...");
                detect_best_h264_encoder()
            }
        } else {
            eprintln!("Auto-detecting video encoder...");
            detect_best_auto_encoder()
        }
    });
    eprintln!("Using encoder: {encoder_kind}");

    let encode_config = EncodeConfig {
        width,
        height,
        fps,
        crf: opts.crf,
        preset: opts.preset.clone(),
        pix_fmt: opts.pix_fmt.clone(),
        output_path: video_only_path.clone(),
        encoder: encoder_kind,
    };

    eprintln!("Starting render...");

    // Pre-skip video frames for negative startTime (video starts before project
    // time 0). Positive-startTime videos are hidden until their startTime — no
    // freeze frame — so begin them hidden.
    for (vref, decoder, has_frame, st) in &mut video_decoders {
        if *st < 0.0 {
            let skip_frames = ((-*st) * fps as f64).round() as u64;
            eprintln!("Skipping {skip_frames} frames for video {vref} (startTime={st}s)");
            for _ in 0..skip_frames {
                if let Some(frame_data) = decoder.next_frame() {
                    if let Some(pixmap) = renderer.get_video_frame_mut(vref) {
                        pixmap.data_mut().copy_from_slice(&frame_data);
                    }
                    decoder.recycle(frame_data);
                    *has_frame = true;
                }
            }
        } else if *st > 0.0 {
            renderer.set_video_hidden(vref, true);
        }
    }

    let encoder = Encoder::new(&encode_config)?;
    let start_time = Instant::now();

    // Threaded frame pipeline: render and encode in parallel.
    let frame_size = (width * height * 4) as usize;
    let (frame_tx, frame_rx) = std::sync::mpsc::sync_channel::<Vec<u8>>(2);
    let (buf_tx, buf_rx) = std::sync::mpsc::sync_channel::<Vec<u8>>(3);

    for _ in 0..3 {
        buf_tx.send(vec![0u8; frame_size])?;
    }

    let writer_handle = std::thread::spawn(move || -> Result<()> {
        let mut encoder = encoder;
        while let Ok(frame) = frame_rx.recv() {
            encoder.write_frame(&frame)?;
            let _ = buf_tx.send(frame); // recycle buffer
        }
        encoder.finish()
    });

    let mut cancelled = false;
    for frame_idx in 0..total_frames {
        if cancel.load(Ordering::Relaxed) {
            cancelled = true;
            break;
        }

        let time = frame_idx as f64 / fps as f64;

        // Advance each threaded video decoder by one frame. A layer is hidden
        // before its startTime and once its decoder is exhausted (content ended),
        // so it stays invisible outside its visible window.
        for (vref, decoder, has_frame, st) in &mut video_decoders {
            if time < *st {
                renderer.set_video_hidden(vref, true);
            } else if let Some(frame_data) = decoder.next_frame() {
                if let Some(pixmap) = renderer.get_video_frame_mut(vref) {
                    pixmap.data_mut().copy_from_slice(&frame_data);
                }
                decoder.recycle(frame_data);
                *has_frame = true;
                renderer.set_video_hidden(vref, false);
            } else {
                // Decoder exhausted → content ended → hide.
                renderer.set_video_hidden(vref, true);
            }
        }

        // Render frame
        let rgba_data = renderer.render_frame(time);

        // Copy into recycled buffer and send to writer thread
        let mut buf = buf_rx.recv().context("Writer thread died")?;
        buf.copy_from_slice(rgba_data);
        frame_tx.send(buf).context("Writer thread died")?;

        // Progress reporting
        let elapsed = start_time.elapsed().as_secs_f64();
        let render_fps = if elapsed > 0.0 {
            (frame_idx + 1) as f64 / elapsed
        } else {
            0.0
        };
        let remaining = if render_fps > 0.0 {
            (total_frames - frame_idx - 1) as f64 / render_fps
        } else {
            0.0
        };
        progress(RenderProgress {
            phase: Phase::Rendering,
            current_frame: frame_idx + 1,
            total_frames,
            elapsed_ms: (elapsed * 1000.0) as u64,
            eta_ms: (remaining * 1000.0) as u64,
        });
    }

    // Print per-phase timing breakdown
    if renderer.frame_count > 0 {
        let n = renderer.frame_count as f64;
        eprintln!(
            "Render breakdown: bg={:.2}ms/frame, text={:.2}ms/frame",
            renderer.time_bg / n * 1000.0,
            renderer.time_text / n * 1000.0,
        );
    }

    // Finish video encoding
    eprintln!("Finalizing video encoding...");
    progress(RenderProgress {
        phase: Phase::Encoding,
        current_frame: total_frames,
        total_frames,
        elapsed_ms: start_time.elapsed().as_millis() as u64,
        eta_ms: 0,
    });
    drop(frame_tx); // signal EOF to writer thread
    writer_handle
        .join()
        .map_err(|_| anyhow::anyhow!("Writer thread panicked"))??;

    if cancelled {
        let _ = std::fs::remove_file(&video_only_path);
        anyhow::bail!("render cancelled");
    }

    // Mux audio if needed (standalone audio tracks + audio from video layers)
    let has_audio_tracks = !audio_refs.is_empty();
    let has_video_audio = video_layers.iter().any(|(_, vol, _)| *vol > 0.0);

    if has_audio_tracks || has_video_audio {
        eprintln!("Muxing audio...");

        let mut audio_temp_files: Vec<(std::path::PathBuf, f64)> = Vec::new();

        // Write standalone audio data to temp files
        for (aref, volume) in &audio_refs {
            if let Some(data) = bundle.media.get(aref) {
                let ext = aref.rsplit('.').next().unwrap_or("mp3");
                let temp = std::env::temp_dir().join(format!(
                    "kary-audio-{}-{}.{}",
                    std::process::id(),
                    aref,
                    ext
                ));
                std::fs::write(&temp, data)
                    .with_context(|| format!("Failed to write audio temp file for {aref}"))?;
                audio_temp_files.push((temp, *volume));
            }
        }

        // Extract audio from video layers with volume > 0
        for (i, (vref, volume, start_time)) in video_layers.iter().enumerate() {
            if *volume <= 0.0 {
                continue;
            }
            if let Some(data) = bundle.media.get(vref) {
                let ext = vref.rsplit('.').next().unwrap_or("mp4");
                let video_temp = std::env::temp_dir().join(format!(
                    "kary-vidaudio-{}-{}.{}",
                    std::process::id(),
                    i,
                    ext
                ));
                let audio_temp = std::env::temp_dir().join(format!(
                    "kary-vidaudio-{}-{}.aac",
                    std::process::id(),
                    i,
                ));
                std::fs::write(&video_temp, data)?;

                // Extract audio track via FFmpeg, applying startTime offset
                let mut extract_args: Vec<String> = Vec::new();
                if *start_time < 0.0 {
                    extract_args.push("-ss".to_string());
                    extract_args.push(format!("{}", -start_time));
                }
                extract_args.push("-i".to_string());
                extract_args.push(video_temp.to_string_lossy().into_owned());
                extract_args.push("-vn".to_string());
                let mut af_parts: Vec<String> = Vec::new();
                if (*volume - 1.0).abs() > f64::EPSILON {
                    af_parts.push(format!("volume={volume}"));
                }
                if *start_time > 0.0 {
                    let delay_ms = (*start_time * 1000.0).round() as i64;
                    af_parts.push(format!("adelay={delay_ms}|{delay_ms}", delay_ms = delay_ms));
                }
                if !af_parts.is_empty() {
                    extract_args.push("-af".to_string());
                    extract_args.push(af_parts.join(","));
                }
                extract_args.push("-c:a".to_string());
                extract_args.push("aac".to_string());
                extract_args.push("-b:a".to_string());
                extract_args.push("192k".to_string());
                extract_args.push("-y".to_string());
                extract_args.push(audio_temp.to_string_lossy().into_owned());

                let status = std::process::Command::new("ffmpeg")
                    .args(&extract_args)
                    .stdin(std::process::Stdio::null())
                    .stdout(std::process::Stdio::null())
                    .stderr(std::process::Stdio::null())
                    .status();

                let _ = std::fs::remove_file(&video_temp);

                if let Ok(s) = status
                    && s.success()
                {
                    audio_temp_files.push((audio_temp, 1.0)); // volume already applied
                }
            }
        }

        let video_path = std::path::PathBuf::from(&video_only_path);
        mux_audio(&video_path, &audio_temp_files, out_path)?;

        // Clean up audio temp files
        for (path, _) in &audio_temp_files {
            let _ = std::fs::remove_file(path);
        }
        let _ = std::fs::remove_file(&video_path);
    }

    let total_elapsed = start_time.elapsed().as_secs_f64();
    eprintln!(
        "Done! Output: {} ({:.1}s total)",
        out_path.display(),
        total_elapsed,
    );

    Ok(())
}

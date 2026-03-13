// ---------------------------------------------------------------------------
// kary-render — Native CLI renderer for kary export bundles.
//
// Usage:
//   kary-render <input.kary-export> [-o output.mp4] [--fps 60] [--crf 18]
//               [--preset slow] [--pix-fmt yuv444p]
// ---------------------------------------------------------------------------

#![allow(
    non_camel_case_types,
    clippy::too_many_arguments,
    clippy::upper_case_acronyms
)]

mod bundle;
mod ffmpeg;
mod isa;
mod renderer;

use std::collections::HashMap;
use std::path::PathBuf;
use std::time::Instant;

use anyhow::{Context, Result};
use clap::Parser;
use tiny_skia::Pixmap;

use bundle::load_bundle;
use ffmpeg::decode::{StreamingVideoDecoder, ThreadedVideoDecoder};
use ffmpeg::encode::{
    EncodeConfig, Encoder, detect_best_av1_encoder, detect_best_encoder, mux_audio,
    parse_encoder_kind,
};
use isa::{BgLayerDef, SetupInstr};
use renderer::Renderer;

#[derive(Parser, Debug)]
#[command(
    name = "kary-render",
    about = "Native renderer for kary export bundles"
)]
struct Args {
    /// Path to the .kary-export bundle.
    input: PathBuf,

    /// Output file path.
    #[arg(short, long, default_value = "output.mp4")]
    output: PathBuf,

    /// Frames per second (overrides the value in the program).
    #[arg(long)]
    fps: Option<u32>,

    /// CRF quality (lower = better, 0–51).
    #[arg(long, default_value_t = 18)]
    crf: u32,

    /// x264 encoding preset.
    #[arg(long, default_value = "slow")]
    preset: String,

    /// Output pixel format.
    #[arg(long, default_value = "yuv444p")]
    pix_fmt: String,

    /// Video encoder: auto, vaapi, nvenc, amf, x264, av1, svtav1, av1-vaapi, av1-nvenc, av1-amf
    #[arg(long, default_value = "auto")]
    encoder: String,
}

fn main() -> Result<()> {
    let args = Args::parse();

    eprintln!("Loading bundle: {}", args.input.display());
    let bundle = load_bundle(&args.input)?;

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

    // CLI fps override
    if let Some(f) = args.fps {
        fps = f;
    }

    let total_frames = (duration * fps as f64).ceil() as u64;
    eprintln!(
        "Resolution: {width}x{height}, FPS: {fps}, Duration: {duration:.1}s, Total frames: {total_frames}"
    );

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
    // Pre-insert blank Pixmaps into the renderer for each video stream.
    // Decoders run on background threads to overlap decode with render.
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
            args.output.to_string_lossy().into_owned()
        };

    // Detect video encoder
    let (parsed_kind, is_av1_auto) = parse_encoder_kind(&args.encoder);
    let encoder_kind = parsed_kind.unwrap_or_else(|| {
        if is_av1_auto {
            eprintln!("Auto-detecting AV1 encoder...");
            detect_best_av1_encoder()
        } else {
            eprintln!("Auto-detecting video encoder...");
            detect_best_encoder()
        }
    });
    eprintln!("Using encoder: {encoder_kind}");

    let encode_config = EncodeConfig {
        width,
        height,
        fps,
        crf: args.crf,
        preset: args.preset.clone(),
        pix_fmt: args.pix_fmt.clone(),
        output_path: video_only_path.clone(),
        encoder: encoder_kind,
    };

    eprintln!("Starting render...");

    // Pre-skip video frames for negative startTime (video starts before project time 0)
    // Pre-decode first frame for positive startTime (freeze frame until video starts)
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
            // Decode first frame as freeze frame
            if let Some(frame_data) = decoder.next_frame() {
                if let Some(pixmap) = renderer.get_video_frame_mut(vref) {
                    pixmap.data_mut().copy_from_slice(&frame_data);
                }
                decoder.recycle(frame_data);
                *has_frame = true;
            }
        }
    }

    let encoder = Encoder::new(&encode_config)?;
    let start_time = Instant::now();

    // Threaded frame pipeline: render and encode in parallel.
    // A writer thread reads frames from a channel and writes them to FFmpeg.
    let frame_size = (width * height * 4) as usize;
    let (frame_tx, frame_rx) = std::sync::mpsc::sync_channel::<Vec<u8>>(2);
    let (buf_tx, buf_rx) = std::sync::mpsc::sync_channel::<Vec<u8>>(3);

    // Pre-allocate 3 frame buffers to avoid repeated allocation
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

    for frame_idx in 0..total_frames {
        let time = frame_idx as f64 / fps as f64;

        // Advance each threaded video decoder by one frame
        for (vref, decoder, has_frame, st) in &mut video_decoders {
            // Only advance the decoder when project time >= startTime
            // For positive startTime, freeze on first frame until we reach that time
            if time >= *st
                && let Some(frame_data) = decoder.next_frame()
            {
                if let Some(pixmap) = renderer.get_video_frame_mut(vref) {
                    pixmap.data_mut().copy_from_slice(&frame_data);
                }
                decoder.recycle(frame_data);
                *has_frame = true;
            }
            // On EOF or before startTime: has_frame stays as-is, pixmap retains last frame data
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
        eprint!(
            "\r  Frame {}/{} ({:.0}%) | {:.1} fps | ETA: {:.0}s    ",
            frame_idx + 1,
            total_frames,
            (frame_idx + 1) as f64 / total_frames as f64 * 100.0,
            render_fps,
            remaining,
        );
    }
    eprintln!();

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
    drop(frame_tx); // signal EOF to writer thread
    writer_handle
        .join()
        .map_err(|_| anyhow::anyhow!("Writer thread panicked"))??;

    // Mux audio if needed (standalone audio tracks + audio from video layers)
    let has_audio_tracks = !audio_refs.is_empty();
    let has_video_audio = video_layers.iter().any(|(_, vol, _)| *vol > 0.0);

    if has_audio_tracks || has_video_audio {
        eprintln!("Muxing audio...");

        let mut audio_temp_files: Vec<(PathBuf, f64)> = Vec::new();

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
                // For negative startTime, skip audio from the beginning
                if *start_time < 0.0 {
                    extract_args.push("-ss".to_string());
                    extract_args.push(format!("{}", -start_time));
                }
                extract_args.push("-i".to_string());
                extract_args.push(video_temp.to_string_lossy().into_owned());
                extract_args.push("-vn".to_string());
                // Build audio filters: volume adjustment and/or delay for positive startTime
                let mut af_parts: Vec<String> = Vec::new();
                if (*volume - 1.0).abs() > f64::EPSILON {
                    af_parts.push(format!("volume={volume}"));
                }
                if *start_time > 0.0 {
                    // Delay audio by startTime (in milliseconds for adelay filter)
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

        let video_path = PathBuf::from(&video_only_path);
        mux_audio(&video_path, &audio_temp_files, &args.output)?;

        // Clean up audio temp files
        for (path, _) in &audio_temp_files {
            let _ = std::fs::remove_file(path);
        }
    }

    let total_elapsed = start_time.elapsed().as_secs_f64();
    eprintln!(
        "Done! Output: {} ({:.1}s total)",
        args.output.display(),
        total_elapsed,
    );

    Ok(())
}

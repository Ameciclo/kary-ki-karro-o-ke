// ---------------------------------------------------------------------------
// Video output encoding — pipes raw RGBA frames to FFmpeg and handles audio
// muxing for the final output.
// ---------------------------------------------------------------------------

use std::io::Write;
use std::path::Path;
use std::process::{Child, Command, Stdio};

use anyhow::{Context, Result};

/// Available video encoder backends.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VideoEncoderKind {
    /// Software H.264 (libx264) — always available, high quality
    Libx264,
    /// AMD VAAPI hardware encoder (H.264)
    Vaapi,
    /// NVIDIA NVENC hardware encoder (H.264)
    Nvenc,
    /// AMD AMF hardware encoder (H.264)
    Amf,
    /// Software AV1 (libsvtav1) — slower than H.264, better compression
    SvtAv1,
    /// AMD/Intel VAAPI hardware encoder (AV1)
    Av1Vaapi,
    /// NVIDIA NVENC hardware encoder (AV1)
    Av1Nvenc,
    /// AMD AMF hardware encoder (AV1)
    Av1Amf,
}

impl std::fmt::Display for VideoEncoderKind {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Libx264 => write!(f, "libx264 (software H.264)"),
            Self::Vaapi => write!(f, "h264_vaapi (AMD/Intel HW)"),
            Self::Nvenc => write!(f, "h264_nvenc (NVIDIA HW)"),
            Self::Amf => write!(f, "h264_amf (AMD HW)"),
            Self::SvtAv1 => write!(f, "libsvtav1 (software AV1)"),
            Self::Av1Vaapi => write!(f, "av1_vaapi (AMD/Intel HW)"),
            Self::Av1Nvenc => write!(f, "av1_nvenc (NVIDIA HW)"),
            Self::Av1Amf => write!(f, "av1_amf (AMD HW)"),
        }
    }
}

const VAAPI_PROBE_ARGS: &[&str] = &[
    "-init_hw_device",
    "vaapi=va:/dev/dri/renderD128",
    "-vf",
    "format=nv12,hwupload",
];

/// Detect the best available AV1 encoder, or fall back to libsvtav1 or libx264 if no AV1 encoder is available.
pub fn detect_best_av1_encoder() -> VideoEncoderKind {
    let encoders = query_available_encoders();

    if encoders.contains("av1_vaapi") && probe_encoder_works("av1_vaapi", VAAPI_PROBE_ARGS) {
        return VideoEncoderKind::Av1Vaapi;
    }
    if encoders.contains("av1_nvenc") && probe_encoder_works("av1_nvenc", &[]) {
        return VideoEncoderKind::Av1Nvenc;
    }
    if encoders.contains("av1_amf") && probe_encoder_works("av1_amf", &[]) {
        return VideoEncoderKind::Av1Amf;
    }
    if encoders.contains("libsvtav1") {
        return VideoEncoderKind::SvtAv1;
    }

    // Fall back to software H.264 if no AV1 encoder is available
    eprintln!("Warning: No AV1 encoder found, falling back to libx264");
    VideoEncoderKind::Libx264
}

// Detect the best available H.264 encoder, or fall back to libx264.
pub fn detect_best_h264_encoder() -> VideoEncoderKind {
    let encoders = query_available_encoders();

    if encoders.contains("h264_vaapi") && probe_encoder_works("h264_vaapi", VAAPI_PROBE_ARGS) {
        return VideoEncoderKind::Vaapi;
    }
    if encoders.contains("h264_nvenc") && probe_encoder_works("h264_nvenc", &[]) {
        return VideoEncoderKind::Nvenc;
    }
    if encoders.contains("h264_amf") && probe_encoder_works("h264_amf", &[]) {
        return VideoEncoderKind::Amf;
    }

    // Fall back to software encoding if no hardware encoder is available
    VideoEncoderKind::Libx264
}

/// Detect the best available encoder overall, preferring hardware AV1, then
/// hardware H.264, then software encoders.
pub fn detect_best_auto_encoder() -> VideoEncoderKind {
    let encoders = query_available_encoders();

    // Hardware AV1 first (best compression, GPU-accelerated)
    if encoders.contains("av1_vaapi")
        && probe_encoder_works(
            "av1_vaapi",
            &[
                "-init_hw_device",
                "vaapi=va:/dev/dri/renderD128",
                "-vf",
                "format=nv12,hwupload",
            ],
        )
    {
        return VideoEncoderKind::Av1Vaapi;
    }
    if encoders.contains("av1_nvenc") && probe_encoder_works("av1_nvenc", &[]) {
        return VideoEncoderKind::Av1Nvenc;
    }
    if encoders.contains("av1_amf") && probe_encoder_works("av1_amf", &[]) {
        return VideoEncoderKind::Av1Amf;
    }

    // Hardware H.264 next
    if encoders.contains("h264_vaapi") && probe_encoder_works("h264_vaapi", VAAPI_PROBE_ARGS) {
        return VideoEncoderKind::Vaapi;
    }
    if encoders.contains("h264_nvenc") && probe_encoder_works("h264_nvenc", &[]) {
        return VideoEncoderKind::Nvenc;
    }
    if encoders.contains("h264_amf") && probe_encoder_works("h264_amf", &[]) {
        return VideoEncoderKind::Amf;
    }

    // Software encoders last (libx264 is always available and fast)
    VideoEncoderKind::Libx264
}

/// List the encoder selection ids (matching `parse_encoder_kind` / the web
/// dropdown) that actually work on this machine, so the client can hide options
/// that would fail. `auto` and `x264` are always included.
pub fn working_encoder_ids() -> Vec<&'static str> {
    let encoders = query_available_encoders();
    let mut ids = vec!["auto", "x264"];

    let h264_vaapi =
        encoders.contains("h264_vaapi") && probe_encoder_works("h264_vaapi", VAAPI_PROBE_ARGS);
    let h264_nvenc = encoders.contains("h264_nvenc") && probe_encoder_works("h264_nvenc", &[]);
    let h264_amf = encoders.contains("h264_amf") && probe_encoder_works("h264_amf", &[]);
    if h264_vaapi || h264_nvenc || h264_amf {
        ids.push("h264");
    }
    if h264_vaapi {
        ids.push("vaapi");
    }
    if h264_nvenc {
        ids.push("nvenc");
    }
    if h264_amf {
        ids.push("amf");
    }

    let av1_vaapi =
        encoders.contains("av1_vaapi") && probe_encoder_works("av1_vaapi", VAAPI_PROBE_ARGS);
    let av1_nvenc = encoders.contains("av1_nvenc") && probe_encoder_works("av1_nvenc", &[]);
    let av1_amf = encoders.contains("av1_amf") && probe_encoder_works("av1_amf", &[]);
    let svtav1 = encoders.contains("libsvtav1");
    if av1_vaapi || av1_nvenc || av1_amf || svtav1 {
        ids.push("av1");
    }
    if av1_vaapi {
        ids.push("av1-vaapi");
    }
    if av1_nvenc {
        ids.push("av1-nvenc");
    }
    if av1_amf {
        ids.push("av1-amf");
    }
    if svtav1 {
        ids.push("svtav1");
    }
    ids
}

/// Query FFmpeg for the list of available encoders.
fn query_available_encoders() -> String {
    Command::new("ffmpeg")
        .args(["-hide_banner", "-encoders"])
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
        .unwrap_or_default()
}

/// Verify an encoder actually works by trying a tiny encode.
fn probe_encoder_works(encoder: &str, extra_args: &[&str]) -> bool {
    let mut args = vec!["-f", "lavfi", "-i", "nullsrc=s=128x128:d=0.04"];
    args.extend_from_slice(extra_args);
    args.extend([
        "-c:v",
        encoder,
        "-frames:v",
        "1",
        "-f",
        "null",
        "-v",
        "error",
        "-y",
        "/dev/null",
    ]);

    Command::new("ffmpeg")
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|s| s.success())
}

/// Parse encoder kind from CLI string.
/// Returns `(Option<kind>, is_auto)` — `None` kind means auto-detect.
pub fn parse_encoder_kind(s: &str) -> (Option<VideoEncoderKind>, bool) {
    match s {
        "auto" => (None, false),
        "h264" | "h264-auto" | "h264_auto" => (None, true), // auto-detect best H.264 encoder
        "av1" | "av1-auto" | "av1_auto" => (None, true),    // auto-detect best AV1 encoder

        "x264" | "libx264" | "sw" | "software" => (Some(VideoEncoderKind::Libx264), false),
        "svtav1" | "libsvtav1" | "svt-av1" => (Some(VideoEncoderKind::SvtAv1), false),

        "vaapi" | "h264-vaapi" | "h264_vaapi" => (Some(VideoEncoderKind::Vaapi), false),
        "nvenc" | "h264-nvenc" | "h264_nvenc" => (Some(VideoEncoderKind::Nvenc), false),
        "amf" | "h264-amf" | "h264_amf" => (Some(VideoEncoderKind::Amf), false),

        "av1_vaapi" | "av1-vaapi" => (Some(VideoEncoderKind::Av1Vaapi), false),
        "av1_nvenc" | "av1-nvenc" => (Some(VideoEncoderKind::Av1Nvenc), false),
        "av1_amf" | "av1-amf" => (Some(VideoEncoderKind::Av1Amf), false),

        _ => (None, false),
    }
}

/// Configuration for the output encoder.
pub struct EncodeConfig {
    pub width: u32,
    pub height: u32,
    pub fps: u32,
    pub crf: u32,
    pub preset: String,
    pub pix_fmt: String,
    pub output_path: String,
    pub encoder: VideoEncoderKind,
}

impl Default for EncodeConfig {
    fn default() -> Self {
        Self {
            width: 1920,
            height: 1080,
            fps: 30,
            crf: 18,
            preset: "slow".to_string(),
            pix_fmt: "yuv444p".to_string(),
            output_path: "output.mp4".to_string(),
            encoder: VideoEncoderKind::Libx264,
        }
    }
}

/// Encoder that pipes raw RGBA frames to FFmpeg stdin.
pub struct Encoder {
    child: Child,
    stdin: Option<std::process::ChildStdin>,
    frame_size: usize,
}

impl Encoder {
    /// Start the FFmpeg encoding subprocess. Frames are written via `write_frame()`.
    pub fn new(config: &EncodeConfig) -> Result<Self> {
        let mut args: Vec<String> = Vec::new();

        // Input: raw RGBA frames from pipe
        args.extend([
            "-f".into(),
            "rawvideo".into(),
            "-pix_fmt".into(),
            "rgba".into(),
            "-s".into(),
            format!("{}x{}", config.width, config.height),
            "-r".into(),
            config.fps.to_string(),
            "-i".into(),
            "pipe:0".into(),
        ]);

        // Encoder-specific args
        match config.encoder {
            VideoEncoderKind::Vaapi => {
                args.extend([
                    "-init_hw_device".into(),
                    "vaapi=va:/dev/dri/renderD128".into(),
                    "-sws_flags".into(),
                    "lanczos+accurate_rnd+full_chroma_int".into(),
                    "-vf".into(),
                    "format=nv12,hwupload".into(),
                    "-c:v".into(),
                    "h264_vaapi".into(),
                    "-qp".into(),
                    config.crf.to_string(),
                ]);
            }
            VideoEncoderKind::Nvenc => {
                args.extend([
                    "-c:v".into(),
                    "h264_nvenc".into(),
                    "-preset".into(),
                    "p4".into(), // balanced quality/speed
                    "-rc".into(),
                    "constqp".into(),
                    "-qp".into(),
                    config.crf.to_string(),
                    "-pix_fmt".into(),
                    config.pix_fmt.clone(),
                ]);
            }
            VideoEncoderKind::Amf => {
                args.extend([
                    "-c:v".into(),
                    "h264_amf".into(),
                    "-quality".into(),
                    "quality".into(),
                    "-rc".into(),
                    "cqp".into(),
                    "-qp_i".into(),
                    config.crf.to_string(),
                    "-qp_p".into(),
                    config.crf.to_string(),
                    "-pix_fmt".into(),
                    config.pix_fmt.clone(),
                ]);
            }
            VideoEncoderKind::Libx264 => {
                args.extend([
                    "-c:v".into(),
                    "libx264".into(),
                    "-preset".into(),
                    config.preset.clone(),
                    "-crf".into(),
                    config.crf.to_string(),
                    "-tune".into(),
                    "animation".into(),
                    "-pix_fmt".into(),
                    config.pix_fmt.clone(),
                ]);
            }
            VideoEncoderKind::SvtAv1 => {
                args.extend([
                    "-c:v".into(),
                    "libsvtav1".into(),
                    "-preset".into(),
                    "6".into(), // 0=slowest/best, 13=fastest; 6 is balanced
                    "-crf".into(),
                    config.crf.to_string(),
                    "-pix_fmt".into(),
                    config.pix_fmt.clone(),
                    "-svtav1-params".into(),
                    "tune=0".into(), // 0=VQ (visual quality)
                ]);
            }
            VideoEncoderKind::Av1Vaapi => {
                args.extend([
                    "-init_hw_device".into(),
                    "vaapi=va:/dev/dri/renderD128".into(),
                    "-sws_flags".into(),
                    "lanczos+accurate_rnd+full_chroma_int".into(),
                    "-vf".into(),
                    "format=p010le,hwupload".into(),
                    "-c:v".into(),
                    "av1_vaapi".into(),
                    "-profile".into(),
                    "0".into(),
                    "-qp".into(),
                    config.crf.to_string(),
                ]);
            }
            VideoEncoderKind::Av1Nvenc => {
                args.extend([
                    "-c:v".into(),
                    "av1_nvenc".into(),
                    "-preset".into(),
                    "p4".into(),
                    "-rc".into(),
                    "constqp".into(),
                    "-qp".into(),
                    config.crf.to_string(),
                    "-pix_fmt".into(),
                    config.pix_fmt.clone(),
                ]);
            }
            VideoEncoderKind::Av1Amf => {
                args.extend([
                    "-c:v".into(),
                    "av1_amf".into(),
                    "-quality".into(),
                    "quality".into(),
                    "-rc".into(),
                    "cqp".into(),
                    "-qp_i".into(),
                    config.crf.to_string(),
                    "-qp_p".into(),
                    config.crf.to_string(),
                    "-pix_fmt".into(),
                    config.pix_fmt.clone(),
                ]);
            }
        }

        // Common output args
        args.extend([
            "-movflags".into(),
            "+faststart".into(),
            "-v".into(),
            "error".into(),
            "-y".into(),
            config.output_path.clone(),
        ]);

        let mut child = Command::new("ffmpeg")
            .args(&args)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .spawn()
            .context("Failed to spawn FFmpeg for encoding. Is FFmpeg installed?")?;

        let stdin = child.stdin.take().unwrap();
        let frame_size = (config.width * config.height * 4) as usize;

        Ok(Self {
            child,
            stdin: Some(stdin),
            frame_size,
        })
    }

    /// Write a single RGBA frame (must be exactly width\*height\*4 bytes).
    pub fn write_frame(&mut self, rgba_data: &[u8]) -> Result<()> {
        debug_assert_eq!(rgba_data.len(), self.frame_size);
        self.stdin
            .as_mut()
            .context("Encoder stdin already closed")?
            .write_all(rgba_data)
            .context("Failed to write frame to FFmpeg")?;
        Ok(())
    }

    /// Finish encoding — closes stdin and waits for FFmpeg to complete.
    pub fn finish(mut self) -> Result<()> {
        // Drop stdin to signal EOF to FFmpeg
        self.stdin.take();
        let status = self.child.wait().context("FFmpeg process failed")?;
        if !status.success() {
            anyhow::bail!("FFmpeg encoding exited with status {}", status);
        }
        Ok(())
    }
}

// If not explicitly finished, the child process and stdin will be dropped
// normally — stdin drop signals EOF, and the child will be reaped.

/// Mux audio tracks into an existing video file.
///
/// `video_path` — path to the video-only MP4 from the encoder.
/// `audio_files` — list of (temp_path, volume) for each audio track.
/// `output_path` — final output path.
pub fn mux_audio(
    video_path: &Path,
    audio_files: &[(std::path::PathBuf, f64)],
    output_path: &Path,
) -> Result<()> {
    if audio_files.is_empty() {
        // No audio — just rename/copy the video file
        if video_path != output_path {
            std::fs::rename(video_path, output_path)
                .or_else(|_| std::fs::copy(video_path, output_path).map(|_| ()))
                .context("Failed to move video to output path")?;
        }
        return Ok(());
    }

    let mut args: Vec<String> = vec!["-i".into(), video_path.to_string_lossy().into()];

    // Add audio inputs
    for (path, _) in audio_files {
        args.push("-i".into());
        args.push(path.to_string_lossy().into());
    }

    // Copy video stream
    args.extend(["-c:v".into(), "copy".into()]);

    if audio_files.len() == 1 {
        // Single audio: direct encode
        let vol = audio_files[0].1;
        if (vol - 1.0).abs() > 0.01 {
            args.extend(["-af".into(), format!("volume={vol}")]);
        }
        args.extend(["-c:a".into(), "aac".into(), "-b:a".into(), "256k".into()]);
    } else {
        // Multiple audio tracks: amix filter
        let n = audio_files.len();
        let mut filter = String::new();

        for (i, (_, vol)) in audio_files.iter().enumerate() {
            let input_idx = i + 1; // 0 is video
            if (vol - 1.0).abs() > 0.01 {
                filter.push_str(&format!("[{input_idx}:a]volume={vol}[a{i}];"));
            } else {
                filter.push_str(&format!("[{input_idx}:a]acopy[a{i}];"));
            }
        }

        // Mix all adjusted audio streams
        for i in 0..n {
            filter.push_str(&format!("[a{i}]"));
        }
        filter.push_str(&format!("amix=inputs={n}:duration=longest[aout]"));

        args.extend([
            "-filter_complex".into(),
            filter,
            "-map".into(),
            "0:v".into(),
            "-map".into(),
            "[aout]".into(),
            "-c:a".into(),
            "aac".into(),
            "-b:a".into(),
            "256k".into(),
        ]);
    }

    args.extend([
        "-v".into(),
        "error".into(),
        "-y".into(),
        output_path.to_string_lossy().into(),
    ]);

    let status = Command::new("ffmpeg")
        .args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .status()
        .context("Failed to spawn FFmpeg for audio muxing")?;

    if !status.success() {
        anyhow::bail!("FFmpeg audio muxing exited with status {}", status);
    }

    // Clean up intermediate video-only file if output is different
    if video_path != output_path {
        let _ = std::fs::remove_file(video_path);
    }

    Ok(())
}

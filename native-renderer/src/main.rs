// ---------------------------------------------------------------------------
// kary-render — CLI entry point.
//
// Usage:
//   kary-render <input.kary-export> [-o output.mp4] [--fps 60] [--crf 18] ...
//   kary-render serve [--port 9783] [--out-dir DIR] [--allow-origin ORIGIN]...
//
// The render pipeline lives in the library crate (`kary_render::run_render`);
// the daemon lives in `kary_render::server`.
// ---------------------------------------------------------------------------

use std::path::PathBuf;
use std::sync::atomic::AtomicBool;

use anyhow::{Context, Result};
use clap::{Args, Parser, Subcommand};

use kary_render::bundle::load_bundle;
use kary_render::server::{ServeConfig, serve};
use kary_render::{Phase, RenderOptions, RenderProgress, run_render};

#[derive(Parser, Debug)]
#[command(
    name = "kary-render",
    about = "Native renderer for kary export bundles",
    args_conflicts_with_subcommands = true
)]
struct Cli {
    /// One-shot render flags (used when no subcommand is given).
    #[command(flatten)]
    render: RenderArgs,

    #[command(subcommand)]
    command: Option<Command>,
}

#[derive(Subcommand, Debug)]
enum Command {
    /// Run an HTTP + WebSocket daemon the kary web app can drive.
    Serve(ServeArgs),
}

#[derive(Args, Debug, Clone)]
struct RenderArgs {
    /// Path to the .kary-export bundle.
    input: Option<PathBuf>,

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

    /// Output resolution scale factor (1.0 = native, 2.0 = 2× each dim → 3840×2160 from 1920×1080).
    #[arg(long, default_value_t = 1.0)]
    scale: f64,
}

#[derive(Args, Debug)]
struct ServeArgs {
    /// Port to listen on (bound to 127.0.0.1 only).
    #[arg(long, default_value_t = 9783)]
    port: u16,

    /// Headless output directory. If set, the daemon writes here instead of
    /// opening a native save dialog.
    #[arg(long)]
    out_dir: Option<PathBuf>,

    /// Extra allowed web origins, beyond the built-in defaults.
    #[arg(long)]
    allow_origin: Vec<String>,

    /// Exit after this many seconds with no requests and no active render.
    /// 0 disables it. With systemd socket activation the daemon re-launches on
    /// the next request, so this lets it sleep when unused.
    #[arg(long, default_value_t = 0)]
    idle_timeout: u64,
}

impl RenderArgs {
    fn to_options(&self) -> RenderOptions {
        RenderOptions {
            fps: self.fps,
            crf: self.crf,
            preset: self.preset.clone(),
            pix_fmt: self.pix_fmt.clone(),
            encoder: self.encoder.clone(),
            scale: self.scale,
        }
    }
}

fn run_cli(args: &RenderArgs) -> Result<()> {
    let input = args
        .input
        .as_ref()
        .context("missing input bundle (usage: kary-render <input.kary-export>)")?;
    eprintln!("Loading bundle: {}", input.display());
    let bundle = load_bundle(input)?;
    let opts = args.to_options();
    let cancel = AtomicBool::new(false);

    // Live single-line progress on stderr.
    let mut last_phase: Option<Phase> = None;
    let mut on_progress = |p: RenderProgress| {
        if p.phase == Phase::Rendering {
            let elapsed_s = p.elapsed_ms as f64 / 1000.0;
            let fps = if elapsed_s > 0.0 {
                p.current_frame as f64 / elapsed_s
            } else {
                0.0
            };
            let pct = if p.total_frames > 0 {
                p.current_frame as f64 / p.total_frames as f64 * 100.0
            } else {
                0.0
            };
            eprint!(
                "\r  Frame {}/{} ({:.0}%) | {:.1} fps | ETA: {:.0}s    ",
                p.current_frame,
                p.total_frames,
                pct,
                fps,
                p.eta_ms as f64 / 1000.0,
            );
        } else if last_phase == Some(Phase::Rendering) {
            eprintln!();
        }
        last_phase = Some(p.phase);
    };

    run_render(bundle, &args.output, &opts, &mut on_progress, &cancel)
}

fn main() -> Result<()> {
    let cli = Cli::parse();

    match cli.command {
        Some(Command::Serve(serve_args)) => serve(ServeConfig {
            port: serve_args.port,
            out_dir: serve_args.out_dir,
            allow_origins: serve_args.allow_origin,
            idle_timeout_secs: serve_args.idle_timeout,
        }),
        None => run_cli(&cli.render),
    }
}

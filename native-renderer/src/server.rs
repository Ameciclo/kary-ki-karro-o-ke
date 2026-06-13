// ---------------------------------------------------------------------------
// server — HTTP + WebSocket daemon the kary web app drives.
//
// Endpoints:
//   GET  /health           → liveness + capability probe
//   GET  /encoders         → encoder ids that work on this machine
//   POST /render           → submit a .kary-export zip, returns a job id + path
//   GET  /progress/{jobId}  (WebSocket) → streamed progress + terminal result
//
// Binds to 127.0.0.1 only. CORS is restricted to an allowlist; a Private
// Network Access header is added so HTTPS pages may reach localhost.
// ---------------------------------------------------------------------------

use std::net::{Ipv4Addr, SocketAddr};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use anyhow::{Context, Result};
use axum::{
    Json, Router,
    body::Bytes,
    extract::{
        DefaultBodyLimit, Path, Query, Request, State,
        ws::{Message, WebSocket, WebSocketUpgrade},
    },
    http::{HeaderName, HeaderValue, Method, StatusCode, header},
    middleware::{self, Next},
    response::IntoResponse,
    routing::{get, post},
};
use listenfd::ListenFd;
use serde::{Deserialize, Serialize};
use tokio::sync::broadcast;
use tower_http::cors::{AllowOrigin, CorsLayer};
use tower_http::set_header::SetResponseHeaderLayer;

use crate::bundle::load_bundle;
use crate::ffmpeg::encode::working_encoder_ids;
use crate::{RenderOptions, RenderProgress, run_render};

const VERSION: &str = env!("CARGO_PKG_VERSION");

/// True when the daemon was built with the native save-dialog feature.
const HAS_SAVE_DIALOG: bool = cfg!(feature = "save-dialog");

pub struct ServeConfig {
    pub port: u16,
    pub out_dir: Option<PathBuf>,
    pub allow_origins: Vec<String>,
    /// Exit after this many seconds with no requests and no active render.
    /// 0 disables auto-shutdown. Socket activation re-launches on next request.
    pub idle_timeout_secs: u64,
}

impl ServeConfig {
    /// A headless daemon cannot prompt for a path; the client must supply one
    /// and the daemon writes into `out_dir`.
    fn is_headless(&self) -> bool {
        self.out_dir.is_some() || !HAS_SAVE_DIALOG
    }
}

#[derive(Clone)]
struct AppState {
    config: Arc<ServeConfig>,
    active: Arc<Mutex<Option<ActiveJob>>>,
    /// Epoch millis of the last request, used by the idle-shutdown watchdog.
    last_activity: Arc<AtomicI64>,
}

fn now_millis() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

impl AppState {
    fn touch(&self) {
        self.last_activity.store(now_millis(), Ordering::Relaxed);
    }
}

struct ActiveJob {
    id: String,
    tx: broadcast::Sender<WsEvent>,
    cancel: Arc<AtomicBool>,
}

// ---------------------------------------------------------------------------
// Wire types
// ---------------------------------------------------------------------------

#[derive(Serialize)]
struct HealthResponse {
    name: &'static str,
    version: &'static str,
    headless: bool,
}

#[derive(Serialize)]
struct EncodersResponse {
    /// Encoder selection ids that work on this machine (subset of the web dropdown).
    encoders: Vec<&'static str>,
}

#[derive(Deserialize)]
struct RenderParams {
    fps: Option<u32>,
    #[serde(default = "default_crf")]
    crf: u32,
    #[serde(default = "default_preset")]
    preset: String,
    #[serde(default = "default_pix_fmt")]
    pix_fmt: String,
    #[serde(default = "default_encoder")]
    encoder: String,
    #[serde(default = "default_scale")]
    scale: f64,
    /// Desired output file name (without directory). Extension forced to .mp4.
    filename: Option<String>,
}

fn default_crf() -> u32 {
    18
}
fn default_preset() -> String {
    "slow".to_string()
}
fn default_pix_fmt() -> String {
    "yuv444p".to_string()
}
fn default_encoder() -> String {
    "auto".to_string()
}
fn default_scale() -> f64 {
    1.0
}

impl RenderParams {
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

#[derive(Serialize)]
struct RenderResponse {
    job_id: String,
    output_path: String,
}

#[derive(Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum WsEvent {
    #[serde(rename_all = "camelCase")]
    Progress {
        phase: &'static str,
        current_frame: u64,
        total_frames: u64,
        elapsed_ms: u64,
        estimated_remaining_ms: u64,
    },
    #[serde(rename_all = "camelCase")]
    Complete {
        output_path: String,
        total_duration_ms: u64,
    },
    #[serde(rename_all = "camelCase")]
    Error { message: String },
    #[serde(rename_all = "camelCase")]
    Cancelled,
}

impl WsEvent {
    fn from_progress(p: &RenderProgress) -> Self {
        WsEvent::Progress {
            phase: p.phase.as_str(),
            current_frame: p.current_frame,
            total_frames: p.total_frames,
            elapsed_ms: p.elapsed_ms,
            estimated_remaining_ms: p.eta_ms,
        }
    }

    fn is_terminal(&self) -> bool {
        matches!(
            self,
            WsEvent::Complete { .. } | WsEvent::Error { .. } | WsEvent::Cancelled
        )
    }
}

// ---------------------------------------------------------------------------
// Server entry
// ---------------------------------------------------------------------------

pub fn serve(config: ServeConfig) -> Result<()> {
    let rt = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .context("Failed to build tokio runtime")?;
    rt.block_on(serve_async(config))
}

async fn serve_async(config: ServeConfig) -> Result<()> {
    let port = config.port;
    let headless = config.is_headless();

    let mut origins: Vec<HeaderValue> = Vec::new();
    // Built-in origins: the deployed site + local dev servers.
    for o in [
        "https://kary.pages.dev",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
    ] {
        if let Ok(v) = HeaderValue::from_str(o) {
            origins.push(v);
        }
    }
    for o in &config.allow_origins {
        match HeaderValue::from_str(o) {
            Ok(v) => origins.push(v),
            Err(_) => eprintln!("Ignoring invalid --allow-origin: {o}"),
        }
    }

    let cors = CorsLayer::new()
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers([header::CONTENT_TYPE])
        .allow_origin(AllowOrigin::list(origins));

    // Private Network Access: HTTPS public pages reaching http://localhost
    // require this header on the CORS preflight response.
    let pna = SetResponseHeaderLayer::if_not_present(
        HeaderName::from_static("access-control-allow-private-network"),
        HeaderValue::from_static("true"),
    );

    let idle_timeout_secs = config.idle_timeout_secs;

    let state = AppState {
        config: Arc::new(config),
        active: Arc::new(Mutex::new(None)),
        last_activity: Arc::new(AtomicI64::new(now_millis())),
    };

    let app = Router::new()
        .route("/health", get(health))
        .route("/encoders", get(encoders))
        .route("/render", post(render))
        .route("/progress/{job_id}", get(progress_ws))
        .layer(middleware::from_fn_with_state(
            state.clone(),
            track_activity,
        ))
        .layer(DefaultBodyLimit::disable())
        .layer(cors)
        .layer(pna)
        .with_state(state.clone());

    // Prefer a systemd socket-activation fd; otherwise bind ourselves.
    let listener = match ListenFd::from_env().take_tcp_listener(0)? {
        Some(std_listener) => {
            std_listener.set_nonblocking(true)?;
            eprintln!("kary-render daemon using socket-activated fd");
            tokio::net::TcpListener::from_std(std_listener)?
        }
        None => {
            let addr = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
            let l = tokio::net::TcpListener::bind(addr)
                .await
                .with_context(|| format!("Failed to bind {addr}"))?;
            eprintln!("kary-render daemon listening on http://{addr}");
            l
        }
    };

    if headless {
        eprintln!("Mode: headless (writes to configured output dir; no save dialog)");
    } else {
        eprintln!("Mode: interactive (native save dialog per render)");
    }
    if idle_timeout_secs > 0 {
        eprintln!("Idle shutdown: after {idle_timeout_secs}s with no activity");
    }

    axum::serve(listener, app)
        .with_graceful_shutdown(idle_watchdog(state, idle_timeout_secs))
        .await
        .context("Server error")?;
    eprintln!("kary-render daemon stopped");
    Ok(())
}

/// Resolves (triggering graceful shutdown) once the daemon has been idle longer
/// than `timeout_secs` with no active render. Never resolves if disabled.
async fn idle_watchdog(state: AppState, timeout_secs: u64) {
    if timeout_secs == 0 {
        std::future::pending::<()>().await;
        return;
    }
    let timeout_ms = (timeout_secs * 1000) as i64;
    let tick = Duration::from_secs((timeout_secs / 4).clamp(1, 30));
    loop {
        tokio::time::sleep(tick).await;
        let busy = state.active.lock().unwrap().is_some();
        if busy {
            continue;
        }
        let idle_ms = now_millis() - state.last_activity.load(Ordering::Relaxed);
        if idle_ms >= timeout_ms {
            eprintln!("kary-render daemon idle for {timeout_secs}s — shutting down");
            return;
        }
    }
}

/// Records request activity so the idle watchdog can tell when to exit.
async fn track_activity(
    State(state): State<AppState>,
    req: Request,
    next: Next,
) -> impl IntoResponse {
    state.touch();
    next.run(req).await
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

async fn health(State(state): State<AppState>) -> Json<HealthResponse> {
    Json(HealthResponse {
        name: "kary-render",
        version: VERSION,
        headless: state.config.is_headless(),
    })
}

async fn encoders() -> Json<EncodersResponse> {
    Json(EncodersResponse {
        encoders: working_encoder_ids(),
    })
}

async fn render(
    State(state): State<AppState>,
    Query(params): Query<RenderParams>,
    body: Bytes,
) -> Result<Json<RenderResponse>, (StatusCode, String)> {
    // One render at a time.
    {
        let guard = state.active.lock().unwrap();
        if guard.is_some() {
            return Err((StatusCode::CONFLICT, "a render is already running".into()));
        }
    }

    // Resolve the output path before spawning, so we can return it to the client.
    let output = resolve_output(&state.config, params.filename.as_deref())
        .await
        .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))?;
    let output = match output {
        Some(p) => p,
        None => return Err((StatusCode::CONFLICT, "save dialog cancelled".into())),
    };

    let job_id = uuid::Uuid::new_v4().to_string();
    let cancel = Arc::new(AtomicBool::new(false));
    let (tx, _rx) = broadcast::channel::<WsEvent>(256);

    {
        let mut guard = state.active.lock().unwrap();
        *guard = Some(ActiveJob {
            id: job_id.clone(),
            tx: tx.clone(),
            cancel: cancel.clone(),
        });
    }

    let opts = params.to_options();
    let output_str = output.to_string_lossy().into_owned();
    let response = RenderResponse {
        job_id: job_id.clone(),
        output_path: output_str.clone(),
    };

    let state2 = state.clone();
    tokio::task::spawn_blocking(move || {
        let start = Instant::now();

        // Load the bundle from the posted zip (kept in a temp file).
        let bundle = (|| -> Result<crate::bundle::Bundle> {
            let tmp = tempfile::Builder::new()
                .suffix(".kary-export")
                .tempfile()
                .context("Failed to create temp file")?;
            std::fs::write(tmp.path(), &body).context("Failed to write bundle")?;
            load_bundle(tmp.path())
        })();

        let result = match bundle {
            Ok(bundle) => {
                let mut on_progress = |p: RenderProgress| {
                    let _ = tx.send(WsEvent::from_progress(&p));
                };
                run_render(bundle, &output, &opts, &mut on_progress, &cancel)
            }
            Err(e) => Err(e),
        };

        let ev = match result {
            Ok(()) => WsEvent::Complete {
                output_path: output_str,
                total_duration_ms: start.elapsed().as_millis() as u64,
            },
            Err(_) if cancel.load(Ordering::Relaxed) => WsEvent::Cancelled,
            Err(e) => WsEvent::Error {
                message: e.to_string(),
            },
        };
        let _ = tx.send(ev);

        // Release the slot and reset the idle clock from render completion.
        state2.touch();
        let mut guard = state2.active.lock().unwrap();
        if guard.as_ref().is_some_and(|j| j.id == job_id) {
            *guard = None;
        }
    });

    Ok(Json(response))
}

async fn progress_ws(
    State(state): State<AppState>,
    Path(job_id): Path<String>,
    ws: WebSocketUpgrade,
) -> impl IntoResponse {
    let job = {
        let guard = state.active.lock().unwrap();
        match guard.as_ref() {
            Some(j) if j.id == job_id => Some((j.tx.subscribe(), j.cancel.clone())),
            _ => None,
        }
    };

    match job {
        Some((rx, cancel)) => ws.on_upgrade(move |socket| progress_loop(socket, rx, cancel)),
        None => (StatusCode::NOT_FOUND, "no such job").into_response(),
    }
}

async fn progress_loop(
    mut socket: WebSocket,
    mut rx: broadcast::Receiver<WsEvent>,
    cancel: Arc<AtomicBool>,
) {
    loop {
        tokio::select! {
            event = rx.recv() => match event {
                Ok(ev) => {
                    let terminal = ev.is_terminal();
                    if let Ok(text) = serde_json::to_string(&ev)
                        && socket.send(Message::Text(text.into())).await.is_err()
                    {
                        cancel.store(true, Ordering::Relaxed);
                        break;
                    }
                    if terminal {
                        break;
                    }
                }
                Err(broadcast::error::RecvError::Lagged(_)) => continue,
                Err(broadcast::error::RecvError::Closed) => break,
            },
            incoming = socket.recv() => match incoming {
                Some(Ok(Message::Close(_))) | None => {
                    cancel.store(true, Ordering::Relaxed);
                    break;
                }
                Some(Err(_)) => {
                    cancel.store(true, Ordering::Relaxed);
                    break;
                }
                Some(Ok(_)) => {} // ignore other client messages
            },
        }
    }
    let _ = socket.send(Message::Close(None)).await;
}

// ---------------------------------------------------------------------------
// Output path resolution
// ---------------------------------------------------------------------------

/// Resolve the destination file. Returns `Ok(None)` only when an interactive
/// save dialog was cancelled by the user.
async fn resolve_output(config: &ServeConfig, filename: Option<&str>) -> Result<Option<PathBuf>> {
    let name = sanitize_filename(filename);

    if let Some(dir) = &config.out_dir {
        std::fs::create_dir_all(dir)
            .with_context(|| format!("Failed to create output dir {}", dir.display()))?;
        return Ok(Some(dir.join(name)));
    }

    #[cfg(feature = "save-dialog")]
    {
        let chosen = tokio::task::spawn_blocking(move || {
            rfd::FileDialog::new()
                .set_file_name(&name)
                .add_filter("MP4 video", &["mp4"])
                .save_file()
        })
        .await
        .context("save dialog task failed")?;
        Ok(chosen)
    }

    #[cfg(not(feature = "save-dialog"))]
    {
        let _ = name;
        anyhow::bail!("headless daemon requires --out-dir (no save dialog available)")
    }
}

/// Strip any directory components and force an `.mp4` extension.
fn sanitize_filename(filename: Option<&str>) -> String {
    let base = filename
        .and_then(|f| {
            std::path::Path::new(f)
                .file_name()
                .map(|s| s.to_string_lossy().into_owned())
        })
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "kary-export".to_string());

    if base.to_ascii_lowercase().ends_with(".mp4") {
        base
    } else {
        format!("{base}.mp4")
    }
}

// ---------------------------------------------------------------------------
// Video input decoding — extracts raw RGBA frames from video files via FFmpeg.
// ---------------------------------------------------------------------------

use std::io::Read;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::mpsc;

use anyhow::{Context, Result};

/// Decode video frames on-demand, returning a decoder that yields one frame at a time.
pub struct StreamingVideoDecoder {
    stdout: std::process::ChildStdout,
    child: std::process::Child,
    buf: Vec<u8>,
    temp_path: PathBuf,
}

impl StreamingVideoDecoder {
    pub fn new(video_data: &[u8], width: u32, height: u32, fps: u32) -> Result<Self> {
        let temp_dir = std::env::temp_dir();
        let temp_path = temp_dir.join(format!("kary-stream-{}.tmp", std::process::id()));
        std::fs::write(&temp_path, video_data)
            .context("Failed to write video data to temp file")?;

        let mut child = Command::new("ffmpeg")
            .args([
                "-hwaccel",
                "auto", // Use HW decoding if available
                "-i",
                temp_path.to_str().unwrap(),
                "-vf",
                &format!("fps={fps},scale={width}:{height}:force_original_aspect_ratio=increase:flags=lanczos,crop={width}:{height}"),
                "-pix_fmt",
                "rgba",
                "-f",
                "rawvideo",
                "-v",
                "error",
                "pipe:1",
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .context("Failed to spawn FFmpeg for streaming video decode")?;

        let stdout = child.stdout.take().unwrap();
        let frame_size = (width * height * 4) as usize;

        Ok(Self {
            stdout,
            child,
            buf: vec![0u8; frame_size],
            temp_path,
        })
    }

    /// Convert into a threaded decoder that reads frames ahead on a background thread.
    /// `buffer_count` controls how many frames are buffered ahead (2-4 recommended).
    pub fn into_threaded(self, buffer_count: usize) -> ThreadedVideoDecoder {
        ThreadedVideoDecoder::new(self, buffer_count)
    }
}

impl Drop for StreamingVideoDecoder {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = std::fs::remove_file(&self.temp_path);
    }
}

/// Video decoder that reads frames on a background thread, buffering ahead.
/// The main thread gets frames without blocking on FFmpeg pipe reads.
pub struct ThreadedVideoDecoder {
    frame_rx: mpsc::Receiver<Vec<u8>>,
    buf_tx: mpsc::SyncSender<Vec<u8>>,
    handle: Option<std::thread::JoinHandle<()>>,
}

impl ThreadedVideoDecoder {
    fn new(mut decoder: StreamingVideoDecoder, buffer_count: usize) -> Self {
        let frame_size = decoder.buf.len();
        let (frame_tx, frame_rx) = mpsc::sync_channel::<Vec<u8>>(buffer_count);
        let (buf_tx, buf_rx) = mpsc::sync_channel::<Vec<u8>>(buffer_count + 1);

        // Pre-allocate frame buffers
        for _ in 0..=buffer_count {
            let _ = buf_tx.send(vec![0u8; frame_size]);
        }

        let handle = std::thread::spawn(move || {
            // Get a recycled buffer (or stop if main thread dropped)
            while let Ok(mut buf) = buf_rx.recv() {
                // Read one frame from FFmpeg
                match decoder.stdout.read_exact(&mut buf) {
                    Ok(()) => {
                        if frame_tx.send(buf).is_err() {
                            break; // main thread dropped
                        }
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::UnexpectedEof => {
                        break; // EOF
                    }
                    Err(_) => break,
                }
            }
            // decoder drops here, killing FFmpeg
        });

        Self {
            frame_rx,
            buf_tx,
            handle: Some(handle),
        }
    }

    /// Get the next decoded frame. Returns None on EOF.
    /// The returned Vec must be recycled via `recycle()` to avoid allocation.
    pub fn next_frame(&self) -> Option<Vec<u8>> {
        self.frame_rx.recv().ok()
    }

    /// Return a buffer to the pool for reuse.
    pub fn recycle(&self, buf: Vec<u8>) {
        let _ = self.buf_tx.send(buf);
    }
}

impl Drop for ThreadedVideoDecoder {
    fn drop(&mut self) {
        // Drop channels to signal the decode thread to stop
        // (frame_rx and buf_tx are dropped with self)
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
    }
}

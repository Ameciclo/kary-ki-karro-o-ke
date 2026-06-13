# kary-render

This is the Rust-based native renderer for kary. It uses the system's FFmpeg to
render a final video from the `.kary-export` bundle created by the web editor.
It should be 5-10x faster than the web-based renderer (depending on the
available hardware).

To use kary-render, you'll need to have [FFmpeg](https://ffmpeg.org/) installed
on your system. You can then run the renderer with the following command:

```sh
kary-render <path-to-export-bundle> -o <output-video-path>
```

Use `kary-render --help` for more options and information.

## Daemon mode

kary-render also supports a daemon mode, which allows it to run as a background
service, accepting jobs from the web editor via a simple HTTP API. To start
kary-render in daemon mode, use the following command:

```sh
kary-render serve
```

The web editor will automatically detect the running daemon and allow sending
rendering jobs directly to it without manually downloading the export bundle.

If you are on a systemd-based Linux distribution, you can set up a systemd user
service and socket to automatically start the kary-render daemon when needed.
Copy [systemd/kary-render.service](./systemd/kary-render.service) and
[systemd/kary-render.socket](./systemd/kary-render.socket) to
`~/.config/systemd/user/`, then enable and start the socket:

```sh
systemctl --user enable --now kary-render.socket
```

Now, whenever the web editor tries to connect to the kary-render daemon, systemd
will automatically start it if it's not already running. The daemon will also
stop itself after a period of inactivity if there are no rendering jobs to
process.

## Building from source

Use `cargo build --release` to build the renderer from source. The resulting
binary will be located in `target/release/kary-render`. You can then run it as
described above.

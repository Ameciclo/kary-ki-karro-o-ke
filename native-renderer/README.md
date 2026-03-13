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

## Building from source

Use `cargo build --release` to build the renderer from source. The resulting
binary will be located in `target/release/kary-render`. You can then run it as
described above.

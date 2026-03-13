#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# build-native.sh — Cross-compile kary-render for distribution targets.
#
# Outputs land in static/kary-render/ so they are served by the web app and
# can be offered as downloads from the Export dialog.
#
# Required host tools:
#   • Rust toolchain (rustup)
#   • musl-gcc                — for x86_64-unknown-linux-musl
#   • aarch64-linux-gnu-gcc   — for aarch64-unknown-linux-gnu
#   • x86_64-w64-mingw32-gcc  — for x86_64-pc-windows-gnu
# ---------------------------------------------------------------------------
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NATIVE_DIR="$REPO_ROOT/native-renderer"
OUT_DIR="$REPO_ROOT/static/kary-render"

# target triple → output filename
declare -A TARGETS=(
  ["x86_64-unknown-linux-musl"]="kary-render-linux-x86_64"
  ["aarch64-unknown-linux-gnu"]="kary-render-linux-aarch64"
  ["x86_64-pc-windows-gnu"]="kary-render-windows-x86_64.exe"
)

# target triple → required cross-compiler binary
declare -A REQUIRED_TOOLS=(
  ["x86_64-unknown-linux-musl"]="musl-gcc"
  ["aarch64-unknown-linux-gnu"]="aarch64-linux-gnu-gcc"
  ["x86_64-pc-windows-gnu"]="x86_64-w64-mingw32-gcc"
)

# target triple → binary filename produced by cargo
declare -A CARGO_BINARY=(
  ["x86_64-unknown-linux-musl"]="kary-render"
  ["aarch64-unknown-linux-gnu"]="kary-render"
  ["x86_64-pc-windows-gnu"]="kary-render.exe"
)

echo "🔨  kary — native renderer cross-compilation"
echo ""
mkdir -p "$OUT_DIR"

# Ensure required Rust targets are installed
for TARGET in "${!TARGETS[@]}"; do
  if ! rustup target list --installed 2>/dev/null | grep -q "^${TARGET}$"; then
    echo "➕  Installing Rust target: $TARGET"
    rustup target add "$TARGET"
  fi
done

BUILT=0
SKIPPED=0

# Build each target
for TARGET in "${!TARGETS[@]}"; do
  OUT_NAME="${TARGETS[$TARGET]}"
  REQUIRED_TOOL="${REQUIRED_TOOLS[$TARGET]}"
  CARGO_BIN="${CARGO_BINARY[$TARGET]}"

  if ! command -v "$REQUIRED_TOOL" &>/dev/null; then
    echo "⚠️   Skipping $TARGET — $REQUIRED_TOOL not found in PATH"
    (( SKIPPED++ )) || true
    continue
  fi

  echo ""
  echo "▶  $TARGET  →  $OUT_NAME"
  (
    cd "$NATIVE_DIR"
    cargo build --release --target "$TARGET" 2>&1 | sed 's/^/   /'
  )

  SRC="$NATIVE_DIR/target/$TARGET/release/$CARGO_BIN"
  DST="$OUT_DIR/$OUT_NAME"

  if [[ -f "$SRC" ]]; then
    cp "$SRC" "$DST"
    echo "   ✅  $OUT_NAME  ($(du -sh "$DST" | cut -f1))"
    (( BUILT++ )) || true
  else
    echo "   ❌  Build succeeded but binary not found at $SRC"
    exit 1
  fi
done

echo ""
echo "──────────────────────────────────────────────"
echo "  Built: $BUILT   Skipped: $SKIPPED"
echo ""
if [[ $BUILT -gt 0 ]]; then
  echo "📦  Binaries written to static/kary-render/:"
  ls -lh "$OUT_DIR"
fi

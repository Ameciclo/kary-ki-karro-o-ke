#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# ki-karro-oke — instalador local do servidor de processamento
#
# Gera, na pasta ./ki-karro-oke-server (fora do git), um servidor FastAPI com:
#   • Separação vocal (python-audio-separator / UVR)
#   • Alinhamento forçado (stable-ts)      • Transcrição (faster-whisper)
# Fila sequencial, cache por hash (não reprocessa o mesmo áudio), token de
# autenticação e OpenAPI em http://localhost:8000/docs.
#
# Uso:
#   bash scripts/install-ki-karro-oke-server.sh          # gera + builda + sobe
#   bash scripts/install-ki-karro-oke-server.sh --no-build  # só gera os arquivos
#   bash scripts/install-ki-karro-oke-server.sh --gpu       # NVIDIA + Ollama
#   bash scripts/install-ki-karro-oke-server.sh --token MEUTOKEN
#   bash scripts/install-ki-karro-oke-server.sh --no-open  # não abre o navegador
#
# Os programas são elementos existentes (baixados pelo pip dentro do Docker) —
# por isso a pasta gerada fica fora do repositório.
# ---------------------------------------------------------------------------
set -euo pipefail

DEST="ki-karro-oke-server"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
BUILD=1
TOKEN=""
GPU=0
OPEN_BROWSER=1
while [[ $# -gt 0 ]]; do
  case "$1" in
    --no-build) BUILD=0 ;;
    --gpu) GPU=1 ;;
    --no-open) OPEN_BROWSER=0 ;;
    --token) TOKEN="${2:?--token precisa de um valor}"; shift ;;
    *) DEST="$1" ;;
  esac
  shift
done

command -v docker >/dev/null || { echo "✗ Docker não encontrado. Instale em https://docs.docker.com/get-docker/ e rode de novo."; exit 1; }
docker compose version >/dev/null 2>&1 || { echo "✗ docker compose não disponível (Docker recente tem junto)."; exit 1; }

# Reaproveita o token de uma instalação anterior, se existir.
if [[ -f "$DEST/.env" ]] && grep -q "^KIKARRO_TOKEN=" "$DEST/.env"; then
  TOKEN="$(grep '^KIKARRO_TOKEN=' "$DEST/.env" | cut -d= -f2-)"
  echo "→ reutilizando token da instalação anterior"
else
  [[ -n "$TOKEN" ]] || TOKEN="$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')"
fi

mkdir -p "$DEST/app"
echo "→ gerando $DEST/ ..."

# ---------------------------------------------------------------------------
cat > "$DEST/app/main.py" <<'PYEOF'
"""ki-karro-oke-server — processamento musical opcional para o Ki-Karro-Okê.

Contrato (o editor já fala isso):
  GET    /capabilities            serviços + modelos + tamanho/RAM estimados
  POST   /jobs                    (multipart: service, model?, params, hash?, file)
  GET    /jobs                    histórico
  GET    /jobs/{id}               estado/progresso
  DELETE /jobs/{id}               cancelar
  GET    /jobs/{id}/files/{name}  resultado

Fila sequencial (1 trabalho por vez) para não sobrecarregar a máquina;
resultados reaproveitados por hash; uploads removidos após o processamento.
Serviços pesados são importados com preguiça: o que não está instalado
aparece como indisponível em /capabilities.
"""
import hashlib
import importlib.util
import json
import os
import queue
import shutil
import threading
import time
import uuid
import urllib.request
import urllib.error
from pathlib import Path
from typing import Any, Callable, Optional

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse

TOKEN = os.environ.get("KIKARRO_TOKEN", "")
DATA = Path(os.environ.get("KIKARRO_DATA_DIR", "/data"))
MODELS = Path(os.environ.get("KIKARRO_MODELS_DIR", "/models"))
UPLOAD, RESULTS = DATA / "uploads", DATA / "results"
for d in (UPLOAD, RESULTS, MODELS):
    d.mkdir(parents=True, exist_ok=True)

app = FastAPI(
    title="ki-karro-oke-server",
    description="Serviços de processamento musical e IA para o Ki-Karro-Okê. Opcional: o editor funciona sem este servidor.",
    version="0.1.0",
)
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=os.environ.get(
        "KIKARRO_CORS", r"^https?://(localhost|karaoke\.localhost|127\.0\.0\.1)(:\d+)?$"
    ),
    allow_methods=["*"],
    allow_headers=["*"],
)


def require_token(authorization: str = Header(default="")) -> None:
    if TOKEN and authorization != f"Bearer {TOKEN}":
        raise HTTPException(status_code=401, detail="Token inválido")


def module_available(name: str) -> bool:
    try:
        return importlib.util.find_spec(name) is not None
    except (ImportError, ValueError):
        return False


# ---------------------------------------------------------------------------
# Serviços: cada função roda dentro do worker e devolve a lista de arquivos.
# ---------------------------------------------------------------------------

class JobCancelled(Exception):
    pass


ProgressFn = Callable[[float, str], None]
ServiceFn = Callable[[Optional[Path], str, dict, Path, ProgressFn], list]

SERVICES: dict[str, dict[str, Any]] = {}


def register_service(
    service_id: str,
    label: str,
    models: list,
    fn: ServiceFn,
    needs_file: bool = True,
) -> None:
    SERVICES[service_id] = {
        "id": service_id,
        "label": label,
        "models": models,
        "run": fn,
        "needsFile": needs_file,
    }


# --- Separação vocal (UVR via python-audio-separator) ----------------------

def run_separate(input_path: Path, model: str, params: dict, out: Path, progress: ProgressFn) -> list:
    # A API mudou entre versões: ≤0.4x exportava do pacote raiz e recebia
    # `model_filename` no construtor; ≥0.49 mora em audio_separator.separator e
    # o modelo é escolhido em load_model(). Aceitamos as duas formas.
    try:
        from audio_separator import Separator as _OldSeparator
        sep = _OldSeparator(
            model_filename=model,
            model_file_dir=str(MODELS / "uvr"),
            output_dir=str(out),
        )
    except (ImportError, TypeError):
        from audio_separator.separator import Separator

        sep = Separator(model_file_dir=str(MODELS / "uvr"), output_dir=str(out))
        sep.load_model(model)

    progress(0.05, "carregando modelo UVR (1ª vez baixa ~66 MB)")
    progress(0.4, "separando voz e instrumental")
    produced = sep.separate(str(input_path))
    if not produced:
        raise RuntimeError("o separador não gerou arquivos")

    vocals = next((f for f in produced if "Vocals" in f), produced[0])
    instrumental = next((f for f in produced if "Instrumental" in f), None)
    shutil.move(out / vocals, out / "vocals.wav")
    files = ["vocals.wav"]
    if instrumental and instrumental != vocals:
        shutil.move(out / instrumental, out / "instrumental.wav")
        files.append("instrumental.wav")
    progress(0.95, "finalizando")
    return files


register_service(
    "separate",
    "Separação vocal (voz / instrumental)",
    [
        {
            "id": "UVR-MDX-NET-Inst_HQ_5.onnx",
            "label": "MDX-Net Inst HQ 5 — rápido e leve",
            "downloadBytes": 66_000_000,
            "estimatedRamGb": 1.5,
            "installed": module_available("audio_separator"),
        },
        {
            "id": "mel_band_roformer_karaoke_aufr33_viperx_sdr_10.1956.ckpt",
            "label": "MelBand RoFormer Karaoke — melhor qualidade (pesado)",
            "downloadBytes": 320_000_000,
            "estimatedRamGb": 4.0,
            "installed": module_available("audio_separator"),
        },
    ],
    run_separate,
)


# --- Alinhamento forçado (stable-ts) ---------------------------------------

_align_model_cache: dict[str, Any] = {}


def run_align(input_path: Path, model: str, params: dict, out: Path, progress: ProgressFn) -> list:
    import stable_whisper

    text = str(params.get("text", "")).strip()
    if not text:
        raise RuntimeError("alinhamento precisa da letra em params.text")
    language = str(params.get("language") or "pt")

    progress(0.10, "carregando modelo whisper base (1ª vez baixa ~140 MB)")
    if model not in _align_model_cache:
        _align_model_cache[model] = stable_whisper.load_model(model, download_root=str(MODELS / "whisper"))
    st_model = _align_model_cache[model]

    progress(0.4, "alinhando letra ao áudio")
    # original_split preserva as quebras de linha da letra fornecida:
    # cada linha do usuário vira exatamente um segmento no resultado.
    result = st_model.align(str(input_path), text, language=language, original_split=True)
    if result is None:
        raise RuntimeError("alinhamento falhou — verifique se a letra corresponde ao áudio")

    progress(0.9, "salvando")
    (out / "align.json").write_text(
        json.dumps(result.to_dict(), ensure_ascii=False), encoding="utf-8"
    )
    return ["align.json"]


register_service(
    "align",
    "Alinhamento forçado (letra conhecida → tempos por linha/palavra)",
    [
        {
            "id": "base",
            "label": "Whisper base — rápido",
            "downloadBytes": 140_000_000,
            "estimatedRamGb": 1.5,
            "installed": module_available("stable_whisper"),
        },
        {
            "id": "small",
            "label": "Whisper small — melhor precisão",
            "downloadBytes": 466_000_000,
            "estimatedRamGb": 2.2,
            "installed": module_available("stable_whisper"),
        },
    ],
    run_align,
)


# --- Transcrição (faster-whisper) --------------------------------------------

_transcribe_model_cache: dict[str, Any] = {}


def run_transcribe(input_path: Path, model: str, params: dict, out: Path, progress: ProgressFn) -> list:
    from faster_whisper import WhisperModel

    size_hint = {"small": "~466 MB", "medium": "~1,5 GB"}.get(model, "")
    progress(0.1, f"carregando modelo whisper {model} (1ª vez baixa {size_hint})")
    if model not in _transcribe_model_cache:
        _transcribe_model_cache[model] = WhisperModel(
            model, device="auto", compute_type="int8", download_root=str(MODELS / "hf")
        )
    wm = _transcribe_model_cache[model]

    progress(0.4, "transcrevendo")
    language = params.get("language") or None
    segments, info = wm.transcribe(str(input_path), language=language, word_timestamps=True)
    rows = []
    for seg in segments:
        rows.append(
            {
                "text": (seg.text or "").strip(),
                "start": round(seg.start or 0.0, 3),
                "end": round(seg.end or 0.0, 3),
                "words": [
                    {"word": w.word.strip(), "start": round(w.start or 0.0, 3), "end": round(w.end or 0.0, 3)}
                    for w in (seg.words or [])
                ],
            }
        )

    progress(0.9, "salvando")
    (out / "transcribe.json").write_text(
        json.dumps({"language": info.language, "segments": rows}, ensure_ascii=False),
        encoding="utf-8",
    )
    return ["transcribe.json"]


register_service(
    "transcribe",
    "Transcrição (faster-whisper, PT-BR prioritizado)",
    [
        {
            "id": "small",
            "label": "Whisper small — CPU ok",
            "downloadBytes": 466_000_000,
            "estimatedRamGb": 1.5,
            "installed": module_available("faster_whisper"),
        },
        {
            "id": "medium",
            "label": "Whisper medium — melhor qualidade",
            "downloadBytes": 1_500_000_000,
            "estimatedRamGb": 3.0,
            "installed": module_available("faster_whisper"),
        },
    ],
    run_transcribe,
)


# --- Baixar música/áudio de URL (yt-dlp) --------------------------------------

def run_download(input_path: Optional[Path], model: str, params: dict, out: Path, progress: ProgressFn) -> list:
    import subprocess

    import yt_dlp

    url = str(params.get("url", "")).strip()
    if not url.startswith(("http://", "https://")):
        raise RuntimeError("params.url deve começar com http:// ou https://")

    progress(0.08, "baixando")
    def _ydl_hook(d):
        # Barra real: yt-dlp reporta bytes baixados/total por arquivo.
        status = d.get("status")
        if status == "downloading":
            total = d.get("total_bytes") or d.get("total_bytes_estimate")
            done = d.get("downloaded_bytes") or 0
            if total:
                progress(0.08 + 0.77 * min(1.0, done / total),
                         f"baixando · {done / 1e6:.1f}/{total / 1e6:.1f} MB")
        elif status == "finished":
            progress(0.85, "convertendo para WAV")
    ydl_opts = {
        "format": "bestaudio/best",
        "outtmpl": str(out / "baixa.%(ext)s"),
        "noplaylist": True,
        "quiet": True,
        "progress_hooks": [_ydl_hook],
    }
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        ydl.extract_info(url, download=True)

    sources = sorted(out.glob("baixa.*"))
    if not sources:
        raise RuntimeError("o downloader não gerou arquivo — URL suportada?")

    progress(0.85, "convertendo para WAV")
    subprocess.run(
        ["ffmpeg", "-y", "-i", str(sources[0]), str(out / "audio.wav")],
        check=True,
        capture_output=True,
    )
    for p in sources:
        p.unlink()
    progress(0.95, "finalizando")
    return ["audio.wav"]


register_service(
    "download",
    "Baixar música/áudio de URL (yt-dlp)",
    [],
    run_download,
    needs_file=False,
)


# --- Capa local (DreamShaper 8) e sugestão opcional com Ollama -------------

def run_cover(input_path: Optional[Path], model: str, params: dict, out: Path, progress: ProgressFn) -> list:
    import gc
    import torch
    from diffusers import StableDiffusionPipeline

    prompt = str(params.get("prompt", "")).strip()
    if not prompt or len(prompt) > 12000:
        raise ValueError("Informe um prompt de até 12000 caracteres")
    progress(0.05, "carregando DreamShaper 8 — a primeira execução baixa vários GB e, sem GPU, pode demorar bastante")
    device = "cuda" if torch.cuda.is_available() else "cpu"
    pipe = StableDiffusionPipeline.from_pretrained(
        "Lykon/dreamshaper-8", cache_dir=str(MODELS / "huggingface"),
        torch_dtype=torch.float16 if device == "cuda" else torch.float32,
        use_safetensors=True,
    )
    try:
        if device == "cuda":
            pipe.enable_attention_slicing()
            pipe.enable_vae_slicing()
            pipe.enable_model_cpu_offload()
        else:
            pipe.to(device)
        seed = int(params.get("seed", 0))
        generator = torch.Generator(device=device).manual_seed(seed)
        steps = 25

        def on_step(pipeline, step_index, timestep, callback_kwargs):
            # Diffusers chama a cada passo de difusão: 0.2 (carregado) → 0.9.
            progress(0.2 + 0.7 * ((step_index + 1) / steps),
                     f"gerando imagem · passo {step_index + 1}/{steps}")
            return callback_kwargs

        image = pipe(prompt, width=768, height=432, num_inference_steps=steps,
                     generator=generator, callback_on_step_end=on_step).images[0]
        image.save(out / "cover.png")
        progress(0.95, "finalizando")
        return ["cover.png"]
    finally:
        del pipe
        gc.collect()
        if device == "cuda":
            torch.cuda.empty_cache()


def run_cover_prompt(input_path: Optional[Path], model: str, params: dict, out: Path, progress: ProgressFn) -> list:
    text = str(params.get("text", "")).strip()
    if not text or len(text) > 12000:
        raise ValueError("Informe um texto de até 12000 caracteres")
    # Fixed internal endpoint and model: never forward credentials or a user URL.
    url = os.environ.get("KIKARRO_OLLAMA_URL", "http://ollama:11434").rstrip("/")
    model = "qwen2.5:3b"
    progress(0.1, "consultando Ollama")
    payload = json.dumps({
        "model": model,
        "prompt": "Write a concise English visual description for a 16:9 music cover inspired by the following text. No typography or text in the image. Return only the image prompt.\n\n" + text,
        "stream": False,
        "keep_alive": 0,
    }).encode("utf-8")
    try:
        request = urllib.request.Request(url + "/api/generate", data=payload,
            headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(request, timeout=900) as response:
                result = json.load(response)
        except urllib.error.HTTPError as exc:
            if exc.code != 404:
                raise
            # Primeira utilização: baixa o modelo com progresso real (stream).
            progress(0.12, "baixando modelo Ollama (qwen2.5:3b, ~2 GB) — pode demorar")
            pull = urllib.request.Request(url + "/api/pull",
                data=json.dumps({"model": model, "stream": True}).encode("utf-8"),
                headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(pull, timeout=3600) as response:
                for line in response:
                    try:
                        chunk = json.loads(line.decode("utf-8"))
                    except ValueError:
                        continue
                    if chunk.get("error"):
                        raise RuntimeError(str(chunk["error"])[:300])
                    total, done = chunk.get("total"), chunk.get("completed")
                    if isinstance(total, int) and isinstance(done, int) and total > 0:
                        progress(0.12 + 0.55 * (done / total),
                                f"baixando modelo Ollama · {done / 1e9:.1f}/{total / 1e9:.1f} GB")
                    elif chunk.get("status"):
                        progress(0.3, str(chunk["status"])[:120])
            progress(0.75, "consultando Ollama")
            with urllib.request.urlopen(request, timeout=900) as response:
                result = json.load(response)
    except Exception as exc:
        raise RuntimeError("Ollama indisponível ou modelo não instalado. Verifique se o perfil image está ativo: docker compose --profile image up -d") from exc
    suggestion = str(result.get("response", "")).strip()
    if not suggestion:
        raise RuntimeError("Ollama retornou uma resposta vazia")
    (out / "prompt.txt").write_text(suggestion, encoding="utf-8")
    return ["prompt.txt"]


register_service("cover", "Gerar capa (DreamShaper 8)", [
    {"id": "dreamshaper-8", "label": "DreamShaper 8 · 768×432", "installed": module_available("diffusers")}
], run_cover, needs_file=False)
register_service("cover-prompt", "Sugerir prompt de capa (Ollama)", [
    {"id": "qwen2.5:3b", "label": "Qwen 2.5 3B", "installed": False}
], run_cover_prompt, needs_file=False)


# --- Instalação antecipada dos modelos ---------------------------------------
# Baixa tudo com progresso por etapa, para o primeiro uso de cada serviço não
# "travar" em silêncio. O Ollama reporta bytes reais; os demais, etapas.

_INSTALL_STEPS: list[dict] = [
    {
        "id": "separate",
        "label": "Separação vocal (MDX-Net Inst HQ 5)",
        "weight": 0.03,
        "run": lambda: _install_separate(),
    },
    {
        "id": "align",
        "label": "Alinhamento (Whisper base)",
        "weight": 0.05,
        "run": lambda: _install_align(),
    },
    {
        "id": "transcribe",
        "label": "Transcrição (Whisper small)",
        "weight": 0.06,
        "run": lambda: _install_transcribe(),
    },
    {
        "id": "cover",
        "label": "Capa (DreamShaper 8 · vários GB)",
        "weight": 0.51,
        "run": lambda: _install_cover(),
    },
    {
        "id": "cover-prompt",
        "label": "Sugestão de prompt (Ollama qwen2.5:3b · ~2 GB)",
        "weight": 0.35,
        "run": lambda progress, cancelled: _install_ollama(progress, cancelled),
    },
]


def _install_separate() -> None:
    tmp = DATA / "tmp-install"
    tmp.mkdir(parents=True, exist_ok=True)
    try:
        from audio_separator import Separator as _OldSeparator
        _OldSeparator(model_filename="UVR-MDX-NET-Inst_HQ_5.onnx",
                      model_file_dir=str(MODELS / "uvr"), output_dir=str(tmp))
    except (ImportError, TypeError):
        from audio_separator.separator import Separator
        sep = Separator(model_file_dir=str(MODELS / "uvr"), output_dir=str(tmp))
        sep.load_model("UVR-MDX-NET-Inst_HQ_5.onnx")


def _install_align() -> None:
    import stable_whisper
    stable_whisper.load_model("base", download_root=str(MODELS / "whisper"))


def _install_transcribe() -> None:
    from faster_whisper import WhisperModel
    WhisperModel("small", device="auto", compute_type="int8", download_root=str(MODELS / "hf"))


def _install_cover() -> None:
    import torch
    from diffusers import StableDiffusionPipeline
    device = "cuda" if torch.cuda.is_available() else "cpu"
    StableDiffusionPipeline.from_pretrained(
        "Lykon/dreamshaper-8", cache_dir=str(MODELS / "huggingface"),
        torch_dtype=torch.float16 if device == "cuda" else torch.float32,
        use_safetensors=True,
    )


def _install_ollama(progress: Callable[[float, str], None], cancelled: Callable[[], bool]) -> None:
    url = os.environ.get("KIKARRO_OLLAMA_URL", "http://ollama:11434").rstrip("/")
    pull = urllib.request.Request(url + "/api/pull",
        data=json.dumps({"model": "qwen2.5:3b", "stream": True}).encode("utf-8"),
        headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(pull, timeout=3600) as response:
        for line in response:
            if cancelled():
                raise JobCancelled()
            try:
                chunk = json.loads(line.decode("utf-8"))
            except ValueError:
                continue
            if chunk.get("error"):
                raise RuntimeError(str(chunk["error"])[:300])
            total, completed = chunk.get("total"), chunk.get("completed")
            if isinstance(total, int) and isinstance(completed, int) and total > 0:
                progress(min(1.0, completed / total), "Progresso da camada atual do Ollama")


def run_install_models(input_path: Optional[Path], model: str, params: dict, out: Path, progress: ProgressFn,
                       update: Optional[Callable[[str, str, Optional[str], Optional[float]], Optional[bool]]] = None,
                       cancelled: Optional[Callable[[], bool]] = None) -> list:
    import gc
    import torch

    wanted = params.get("steps")
    steps = [s for s in _INSTALL_STEPS if wanted is None or s["id"] in wanted]
    update = update or (lambda _id, _state, _error, _fraction: None)
    cancelled = cancelled or (lambda: False)
    report: list[dict] = []
    accumulated = 0.0
    total_weight = sum(s["weight"] for s in steps) or 1.0
    for step in steps:
        if cancelled() or update(step["id"], "running", None, None) is False:
            update(step["id"], "cancelled", None, None)
            report.append({"id": step["id"], "ok": False, "error": None, "state": "cancelled"})
            continue
        if model_available(step["id"]) is True:
            update(step["id"], "done", None, None)
            report.append({"id": step["id"], "ok": True, "error": None, "state": "done", "alreadyInstalled": True})
            accumulated += step["weight"]
            continue
        if cancelled():
            update(step["id"], "cancelled", None, None)
            report.append({"id": step["id"], "ok": False, "error": None, "state": "cancelled"})
            continue
        progress(min(0.98, accumulated / total_weight), f"baixando {step['label']}")
        state, error = "done", None
        try:
            if step["id"] == "cover-prompt":
                step["run"](lambda fraction, note: update(step["id"], "running", note, fraction), cancelled)
            else:
                step["run"]()
            if model_available(step["id"]) is False:
                raise RuntimeError("Os arquivos completos do modelo não foram encontrados após a instalação.")
        except JobCancelled:
            state = "cancelled"
        except Exception as exc:  # noqa: BLE001 — relatório continua com os demais
            state, error = "error", str(exc)[:300]
        update(step["id"], state, error, None)
        report.append({"id": step["id"], "ok": state == "done", "error": error, "state": state})
        accumulated += step["weight"]
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    progress(1.0, "instalação cancelada" if cancelled() else "instalação concluída")
    (out / "install.json").write_text(json.dumps({"steps": report}, ensure_ascii=False), encoding="utf-8")
    return ["install.json"]


register_service("install-models", "Instalar/baixar modelos com antecedência", [
    {"id": "all", "label": "Todos os modelos (~7–8 GB)", "installed": True}
], run_install_models, needs_file=False)


# ---------------------------------------------------------------------------
# Fila de trabalhos
# ---------------------------------------------------------------------------

_jobs: dict[str, dict] = {}
_jobs_lock = threading.Lock()
_queue: "queue.Queue[str]" = queue.Queue()

def _snapshot_has(repo: Path, files: list[str]) -> bool:
    """Only complete Hugging Face snapshots count, never partial blobs."""
    snapshots = repo / "snapshots"
    if not snapshots.is_dir() or snapshots.is_symlink():
        return False
    for snapshot in snapshots.iterdir():
        if snapshot.is_dir() and all((snapshot / filename).is_file() and (snapshot / filename).stat().st_size > 0 for filename in files):
            return True
    return False


def model_available(model_id: str) -> Optional[bool]:
    try:
        if model_id == "separate":
            path = MODELS / "uvr" / "UVR-MDX-NET-Inst_HQ_5.onnx"
            return path.is_file() and path.stat().st_size >= 50_000_000
        if model_id == "align":
            path = MODELS / "whisper" / "base.pt"
            return path.is_file() and path.stat().st_size >= 100_000_000
        if model_id == "transcribe":
            return _snapshot_has(MODELS / "hf" / "models--Systran--faster-whisper-small",
                                 ["model.bin", "config.json", "tokenizer.json"])
        if model_id == "cover":
            return _snapshot_has(MODELS / "huggingface" / "models--Lykon--dreamshaper-8",
                                 ["model_index.json", "unet/diffusion_pytorch_model.safetensors",
                                  "vae/diffusion_pytorch_model.safetensors", "text_encoder/model.safetensors"])
        if model_id == "cover-prompt":
            url = os.environ.get("KIKARRO_OLLAMA_URL", "http://ollama:11434").rstrip("/")
            with urllib.request.urlopen(url + "/api/tags", timeout=3) as response:
                models = json.load(response).get("models", [])
            return any(item.get("name") == "qwen2.5:3b" for item in models if isinstance(item, dict))
    except (OSError, ValueError, KeyError, urllib.error.URLError):
        return None
    return None


def managed_model_path(model_id: str) -> Optional[Path]:
    return {
        "separate": MODELS / "uvr" / "UVR-MDX-NET-Inst_HQ_5.onnx",
        "align": MODELS / "whisper" / "base.pt",
        "transcribe": MODELS / "hf" / "models--Systran--faster-whisper-small",
        "cover": MODELS / "huggingface" / "models--Lykon--dreamshaper-8",
    }.get(model_id)


def remove_model_files(model_id: str) -> None:
    """Remove only explicitly named model assets, never whole shared volumes."""
    if model_id == "cover-prompt":
        url = os.environ.get("KIKARRO_OLLAMA_URL", "http://ollama:11434").rstrip("/")
        request = urllib.request.Request(url + "/api/delete", method="DELETE",
            data=json.dumps({"model": "qwen2.5:3b"}).encode(), headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(request, timeout=30):
            pass
        return
    path = managed_model_path(model_id)
    if path is None:
        raise RuntimeError("Modelo desconhecido.")
    if path.is_symlink():
        raise RuntimeError("Caminho do modelo é um link simbólico; remoção recusada.")
    if not path.resolve().is_relative_to(MODELS.resolve()):
        raise RuntimeError("Caminho fora do diretório de modelos; remoção recusada.")
    if path.is_dir():
        shutil.rmtree(path)
    elif path.exists():
        path.unlink()
    if model_id == "align":
        _align_model_cache.pop("base", None)
    if model_id == "transcribe":
        _transcribe_model_cache.pop("small", None)


def public_job(job: dict) -> dict:
    return {
        "id": job["id"],
        "service": job["service"],
        "model": job.get("model"),
        "state": job["state"],
        "progress": round(job["progress"], 3) if job["progress"] is not None else None,
        "etaSeconds": None,
        "queuedAhead": None,
        "inputHash": job.get("inputHash"),
        "files": job.get("files"),
        "error": job.get("error"),
        "note": job.get("note") or None,
        "createdAt": job.get("createdAt"),
        "cancelRequested": bool(job.get("cancelRequested")),
        "steps": [dict(step) for step in job.get("steps", [])],
    }


def result_dir(key: str) -> Path:
    return RESULTS / key


def result_key(file_hash: str, service: str, model: Optional[str], params: dict) -> str:
    canonical = json.dumps({k: params[k] for k in sorted(params)}, ensure_ascii=False)
    raw = f"{file_hash}|{service}|{model or ''}|{canonical}"
    return hashlib.sha256(raw.encode()).hexdigest()[:24]


def worker() -> None:
    while True:
        job_id = _queue.get()
        with _jobs_lock:
            job = _jobs.get(job_id)
            if job is None or job["state"] == "cancelled":
                continue
            job["state"] = "running"
            job["progress"] = 0.0
        started = time.time()
        try:
            service = SERVICES[job["service"]]
            out = result_dir(job["resultKey"])
            if out.exists():
                shutil.rmtree(out)
            out.mkdir(parents=True)

            def progress(fraction: float, note: str) -> None:
                with _jobs_lock:
                    job["progress"] = max(0.0, min(1.0, fraction))
                    job["note"] = note

            def is_cancelled() -> bool:
                with _jobs_lock:
                    return bool(job.get("cancelRequested"))

            def update_step(step_id: str, state: str, detail: Optional[str], fraction: Optional[float]) -> bool:
                with _jobs_lock:
                    if state == "running" and job.get("cancelRequested"):
                        return False
                    for item in job.get("steps", []):
                        if item["id"] == step_id:
                            item.update(state=state, error=detail if state == "error" else None,
                                        note=detail if state == "running" else None, progress=fraction)
                            break
                    return True

            if job["service"] == "install-models":
                files = run_install_models(job["inputPath"], job["model"], job["params"], out,
                                           progress, update_step, is_cancelled)
            else:
                files = service["run"](job["inputPath"], job["model"], job["params"], out, progress)
            with _jobs_lock:
                job["state"] = "cancelled" if job.get("cancelRequested") else "done"
                job["progress"] = 1.0
                job["files"] = [
                    {"name": f, "sizeBytes": (out / f).stat().st_size} for f in files
                ]
                (out / "_meta.json").write_text(
                    json.dumps({"files": files, "seconds": round(time.time() - started, 2)}),
                    encoding="utf-8",
                )
        except JobCancelled:
            with _jobs_lock:
                job["state"] = "cancelled"
        except Exception as exc:  # noqa: BLE001 — surfaced to the editor
            with _jobs_lock:
                job["state"] = "error"
                job["error"] = str(exc)[:500]
        finally:
            try:
                if job["inputPath"] and Path(job["inputPath"]).exists():
                    Path(job["inputPath"]).unlink()  # temporário removido
            except OSError:
                pass


threading.Thread(target=worker, daemon=True).start()


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@app.get("/health")
def health() -> dict:
    return {"ok": True}

@app.get("/", response_class=HTMLResponse)
def setup_page() -> HTMLResponse:
    return HTMLResponse(
        (Path(__file__).parent / "setup.html").read_text(encoding="utf-8"),
        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
                 "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'"},
    )

@app.get("/favicon-ameciclo.svg")
def favicon() -> FileResponse:
    return FileResponse(Path(__file__).parent / "favicon-ameciclo.svg", media_type="image/svg+xml")

@app.get("/models")
def models_status(authorization: str = Header(default="")) -> dict:
    require_token(authorization)
    available = {step["id"]: model_available(step["id"]) for step in _INSTALL_STEPS}
    with _jobs_lock:
        jobs = sorted(_jobs.values(), key=lambda job: job["createdAt"], reverse=True)
        items = []
        for step in _INSTALL_STEPS:
            step_id = step["id"]
            matches = [(job, item) for job in jobs for item in job.get("steps", []) if item["id"] == step_id]
            active = next(((job, item) for job, item in matches if job["state"] in ("queued", "running") and item["state"] in ("queued", "running")), None)
            last = active or (matches[0] if matches else None)
            job, item = last if last else (None, None)
            items.append({
                "id": step_id, "installed": available[step_id],
                "filesPresent": managed_model_path(step_id).exists() if managed_model_path(step_id) is not None else available[step_id],
                "state": item["state"] if item else None,
                "progress": item.get("progress") if item else None,
                "error": item.get("error") if item else None,
                "note": item.get("note") if item else None,
                "jobId": job["id"] if active else None,
                "cancelRequested": bool(job.get("cancelRequested")) if active else False,
            })
    return {"models": items}


@app.delete("/models/{model_id}")
def remove_model(model_id: str, authorization: str = Header(default="")) -> dict:
    require_token(authorization)
    if model_id not in {step["id"] for step in _INSTALL_STEPS}:
        raise HTTPException(status_code=404, detail="Modelo desconhecido")
    # Serializes deletion with job creation and worker startup. Do not remove
    # any model while another operation may be reading or downloading it.
    with _jobs_lock:
        if any(job["state"] in ("queued", "running") for job in _jobs.values()):
            raise HTTPException(status_code=409, detail="Aguarde ou cancele as tarefas antes de remover um modelo.")
        try:
            remove_model_files(model_id)
        except (OSError, RuntimeError, urllib.error.URLError) as exc:
            raise HTTPException(status_code=503, detail=f"Não foi possível remover o modelo: {exc}")
    return {"ok": True}


@app.get("/search")
def search(q: str, authorization: str = Header(default="")) -> dict:
    """Busca fontes por termo (ytsearch) sem baixar nada — só metadados."""
    require_token(authorization)
    if not q.strip():
        raise HTTPException(status_code=400, detail="q é obrigatório")
    try:
        import yt_dlp
    except ImportError:
        raise HTTPException(status_code=503, detail="yt-dlp não instalado nesta instalação")

    with yt_dlp.YoutubeDL({"quiet": True, "noplaylist": True, "playlistend": 5}) as ydl:
        info = ydl.extract_info(f"ytsearch5:{q.strip()}", download=False)

    results = []
    for entry in info.get("entries") or []:
        if not entry:
            continue
        url = entry.get("webpage_url") or entry.get("url") or entry.get("original_url")
        if not url:
            continue
        results.append(
            {
                "title": entry.get("title") or "sem título",
                "channel": entry.get("uploader") or entry.get("channel"),
                "durationSeconds": entry.get("duration"),
                "url": url,
            }
        )
    return {"results": results}


@app.get("/capabilities")
def capabilities(authorization: str = Header(default="")) -> dict:
    require_token(authorization)
    device = "cpu"
    gpu_name = None
    vram = None
    try:
        import torch

        if torch.cuda.is_available():
            device = "cuda"
            gpu_name = torch.cuda.get_device_name(0)
            vram = round(torch.cuda.get_device_properties(0).total_memory / 1e9, 1)
    except Exception:  # noqa: BLE001 — torch ausente é normal no perfil leve
        pass

    def free_gb() -> Optional[float]:
        try:
            return round(shutil.disk_usage(str(DATA)).free / 1e9, 1)
        except OSError:
            return None

    return {
        "name": "ki-karro-oke-server",
        "version": app.version,
        "hardware": {"device": device, "gpuName": gpu_name, "totalVramGb": vram, "freeDiskGb": free_gb()},
        "services": [
            {
                "id": s["id"],
                "label": s["label"],
                "models": s["models"],
            }
            for s in SERVICES.values()
        ],
    }


@app.post("/jobs", status_code=202)
async def create_job(
    authorization: str = Header(default=""),
    service: str = Form(...),
    model: Optional[str] = Form(None),
    params: Optional[str] = Form(None),
    hash: Optional[str] = Form(None),  # noqa: A002 — nome do campo no contrato
    file: Optional[UploadFile] = File(None),
) -> dict:
    require_token(authorization)
    if service not in SERVICES:
        raise HTTPException(status_code=400, detail=f"Serviço desconhecido: {service}")
    spec = SERVICES[service]

    parsed: dict = {}
    if params:
        try:
            parsed = json.loads(params)
            if not isinstance(parsed, dict):
                raise ValueError
        except ValueError:
            raise HTTPException(status_code=400, detail="params precisa ser um objeto JSON")

    if service == "install-models" and "steps" in parsed:
        steps = parsed["steps"]
        valid = {step["id"] for step in _INSTALL_STEPS}
        if not isinstance(steps, list) or not steps or any(not isinstance(step, str) or step not in valid for step in steps):
            raise HTTPException(status_code=400, detail="Escolha ao menos um modelo válido")

    upload_path: Optional[Path] = None
    if file is not None and file.filename:
        if spec["needsFile"] is False:
            raise HTTPException(status_code=400, detail=f"{service} não recebe arquivo; use params")
        ext = Path(file.filename).suffix or ".bin"
        upload_path = UPLOAD / f"{uuid.uuid4()}{ext}"
        with upload_path.open("wb") as out:
            shutil.copyfileobj(file.file, out)
        file_hash = hash or hashlib.sha256(upload_path.read_bytes()).hexdigest()
    else:
        # Trabalhos por URL/fonte: a chave de reuso vem dos parâmetros.
        if spec["needsFile"]:
            raise HTTPException(status_code=400, detail=f"{service} exige um arquivo de áudio")
        canonical = json.dumps(
            {"service": service, "model": model or "", "params": parsed},
            ensure_ascii=False,
            sort_keys=True,
        )
        file_hash = hash or hashlib.sha256(canonical.encode()).hexdigest()

    # Installation must be retryable, even when a prior report recorded failures.
    key = uuid.uuid4().hex if service == "install-models" else result_key(file_hash, service, model, parsed)

    # Reuso: mesmo áudio (ou mesma URL) + serviço + modelo + params → resposta imediata.
    cached = result_dir(key)
    if (cached / "_meta.json").exists():
        files = json.loads((cached / "_meta.json").read_text())["files"]
        job = {
            "id": uuid.uuid4().hex[:12],
            "service": service,
            "model": model,
            "params": parsed,
            "state": "done",
            "progress": 1.0,
            "inputPath": upload_path,
            "resultKey": key,
            "inputHash": file_hash,
            "files": [{"name": f, "sizeBytes": (cached / f).stat().st_size} for f in files],
            "createdAt": time.time(),
            "note": "reaproveitado",
        }
        with _jobs_lock:
            _jobs[job["id"]] = job
        if upload_path is not None:
            upload_path.unlink(missing_ok=True)
        return {"jobId": job["id"], "reused": True}

    job = {
        "id": uuid.uuid4().hex[:12],
        "service": service,
        "model": model,
        "params": parsed,
        "state": "queued",
        "progress": None,
        "inputPath": upload_path,
        "resultKey": key,
        "inputHash": file_hash,
        "files": None,
        "error": None,
        "createdAt": time.time(),
        "note": "",
        "cancelRequested": False,
        "steps": [
            {"id": step["id"], "state": "queued", "error": None, "note": None, "progress": None}
            for step in _INSTALL_STEPS
            if service == "install-models" and ("steps" not in parsed or step["id"] in parsed["steps"])
        ],
    }
    if service == "install-models" and len(job["steps"]) == 1 and model_available(job["steps"][0]["id"]) is True:
        raise HTTPException(status_code=409, detail="Este modelo já está instalado.")
    with _jobs_lock:
        if service == "install-models":
            requested = {item["id"] for item in job["steps"]}
            for existing in _jobs.values():
                if existing["state"] in ("queued", "running") and existing["service"] == "install-models":
                    pending = {item["id"] for item in existing.get("steps", []) if item["state"] in ("queued", "running")}
                    if requested & pending:
                        raise HTTPException(status_code=409, detail="Este modelo já está na fila ou sendo instalado.")
        _jobs[job["id"]] = job
    _queue.put(job["id"])
    return {"jobId": job["id"], "reused": False}


@app.get("/jobs")
def list_jobs(authorization: str = Header(default="")) -> dict:
    require_token(authorization)
    with _jobs_lock:
        jobs = sorted(_jobs.values(), key=lambda j: j["createdAt"], reverse=True)
        return {"jobs": [public_job(j) for j in jobs]}


@app.get("/jobs/{job_id}")
def get_job(job_id: str, authorization: str = Header(default="")) -> dict:
    require_token(authorization)
    with _jobs_lock:
        job = _jobs.get(job_id)
        if job is None:
            raise HTTPException(status_code=404, detail="Tarefa não encontrada")
        queued_ahead = sum(1 for j in _jobs.values() if j["state"] == "queued")
        out = public_job(job)
        if job["state"] == "queued":
            out["queuedAhead"] = max(0, queued_ahead - 1)
        return out


@app.delete("/jobs/{job_id}")
def cancel(job_id: str, authorization: str = Header(default="")) -> dict:
    require_token(authorization)
    with _jobs_lock:
        job = _jobs.get(job_id)
        if job is None:
            raise HTTPException(status_code=404, detail="Tarefa não encontrada")
        if job["state"] in ("done", "error", "cancelled"):
            raise HTTPException(status_code=409, detail="Tarefa já finalizada")
        job["cancelRequested"] = True
        if job["state"] == "queued":
            job["state"] = "cancelled"
            for step in job.get("steps", []):
                step["state"] = "cancelled"
        else:
            job["note"] = "Cancelamento solicitado; aguardando a etapa atual."
        job["error"] = None
    return {"ok": True, "state": job["state"]}


@app.get("/jobs/{job_id}/files/{name}")
def job_file(job_id: str, name: str, authorization: str = Header(default="")) -> FileResponse:
    require_token(authorization)
    with _jobs_lock:
        job = _jobs.get(job_id)
        if job is None:
            raise HTTPException(status_code=404, detail="Tarefa não encontrada")
        allowed = {f["name"] for f in (job.get("files") or [])}
    if name not in allowed:
        raise HTTPException(status_code=404, detail="Arquivo não faz parte da tarefa")
    path = result_dir(job["resultKey"]) / name
    if not path.exists():
        raise HTTPException(status_code=404, detail="Arquivo não encontrado")
    return FileResponse(path, filename=name)
PYEOF

cp "$SCRIPT_DIR/server-setup.html" "$DEST/app/setup.html"
cp "$SCRIPT_DIR/../static/favicon-ameciclo.svg" "$DEST/app/favicon-ameciclo.svg"

# ---------------------------------------------------------------------------
cat > "$DEST/requirements.txt" <<'EOF'
fastapi>=0.110
uvicorn[standard]>=0.29
python-multipart>=0.0.9
# --- Serviços (comente a linha do que não quiser: a imagem fica menor) ---
audio-separator>=0.48
stable-ts>=2.19
faster-whisper>=1.0
yt-dlp>=2025.1.1
diffusers>=0.33,<0.37
transformers>=4.41,<5
accelerate>=1,<2
safetensors>=0.4
EOF

cat > "$DEST/Dockerfile" <<'EOF'
FROM python:3.11-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg build-essential \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
ARG TORCH_INDEX=https://download.pytorch.org/whl/cpu
# torch CPU primeiro: evita puxar a stack CUDA (~2,5GB) em máquinas sem GPU.
RUN pip install --no-cache-dir torch torchaudio torchvision \
      --index-url ${TORCH_INDEX} \
 && pip install --no-cache-dir -r requirements.txt
COPY app/ /app
ENV KIKARRO_MODELS_DIR=/models KIKARRO_DATA_DIR=/data
VOLUME ["/models", "/data"]
EXPOSE 8000
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
EOF

cat > "$DEST/docker-compose.yml" <<'EOF'
services:
  kikarro:
    build: .
    container_name: ki-karro-oke-server
    ports:
      - "8000:8000"
    environment:
      KIKARRO_TOKEN: ${KIKARRO_TOKEN:-}
      # Para liberar outras origens (ex.: servidor na rede da Ameciclo):
      # KIKARRO_CORS: "^https?://(localhost|192\\.168\\..*)(:\\d+)?$"
    volumes:
      - kikarro-models:/models
      - kikarro-data:/data
    restart: unless-stopped
  ollama:
    image: ollama/ollama:latest
    profiles: ["image"]
    volumes:
      - kikarro-ollama:/root/.ollama
    restart: unless-stopped
volumes:
  kikarro-models:
  kikarro-data:
  kikarro-ollama:
EOF

if [[ "$GPU" == "1" ]]; then
cat > "$DEST/docker-compose.gpu.yml" <<'EOF'
services:
  kikarro:
    build:
      args:
        TORCH_INDEX: https://download.pytorch.org/whl/cu124
    gpus: all
  ollama:
    gpus: all
EOF
fi

cat > "$DEST/.env" <<EOF
KIKARRO_TOKEN=$TOKEN
EOF

cat > "$DEST/README.md" <<EOF
# ki-karro-oke-server (gerado localmente — não versionado)

Subir (com Ollama): docker compose --profile image up -d --build
Parar:              docker compose --profile image down
GPU NVIDIA:         docker compose -f docker-compose.yml -f docker-compose.gpu.yml --profile image up -d --build
Docs:               http://localhost:8000/docs
Configuração:       http://localhost:8000/
Token:              $TOKEN

No editor: aba Plugins → "servidores" → adicionar http://localhost:8000
            com o token acima. Modelos baixam na 1ª execução de cada serviço,
            dentro do contêiner (não no terminal): DreamShaper 8 (vários GB)
            para capas; qwen2.5:3b (~2 GB) para sugestões com Ollama.
O perfil GPU exige drivers NVIDIA e NVIDIA Container Toolkit.
EOF

# Mantém a pasta gerada fora do git.
if [[ -f .gitignore ]] && ! grep -q "^ki-karro-oke-server/$" .gitignore; then
  echo "ki-karro-oke-server/" >> .gitignore
fi

echo "✓ arquivos gerados em $DEST/"

if [[ "$BUILD" == "1" ]]; then
  echo "→ docker compose --profile image up -d --build (rebuild + Ollama; pode levar vários minutos)…"
  if [[ "$GPU" == "1" ]]; then
    (cd "$DEST" && docker compose -f docker-compose.yml -f docker-compose.gpu.yml --profile image up -d --build)
  else
    (cd "$DEST" && docker compose --profile image up -d --build)
  fi
  # Percent-encode every token byte so even &, # and non-ASCII characters remain
  # entirely inside the fragment. Fragments are not sent in HTTP requests.
  ENCODED_TOKEN="$(printf '%s' "$TOKEN" | od -An -v -tx1 | tr -s '[:space:]' '\n' | sed '/^$/d; s/^/%/' | tr -d '\n')"
  SETUP_URL="http://localhost:8000/#token=$ENCODED_TOKEN"
  echo
  echo "✓ Servidor no ar: http://localhost:8000  (token: $TOKEN)"
  echo "  Acesso rápido à configuração: $SETUP_URL"
  echo "  Esse link contém o token: não o compartilhe."
  echo "  No editor: aba Plugins → 'servidores' → adicionar http://localhost:8000 (token: $TOKEN)"
  echo "  Docs/OpenAPI: http://localhost:8000/docs"
  if [[ "$OPEN_BROWSER" == "1" && -t 1 && ( -n "${DISPLAY:-}" || -n "${WAYLAND_DISPLAY:-}" ) ]] && command -v xdg-open >/dev/null; then
    echo "  Abrindo a página de configuração no navegador…"
    xdg-open "$SETUP_URL" >/dev/null 2>&1 &
  fi
else
  if [[ "$GPU" == "1" ]]; then
    echo "Para subir: cd $DEST && docker compose -f docker-compose.yml -f docker-compose.gpu.yml --profile image up -d --build"
  else
    echo "Para subir: cd $DEST && docker compose --profile image up -d --build"
  fi
  echo "Token gerado: $TOKEN"
fi

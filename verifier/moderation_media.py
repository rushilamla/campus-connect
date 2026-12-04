"""Decode only local files. All OCR, transcription, and vision inference stay on campus."""
import base64
import csv
import io
import json
import math
import os
import re
import subprocess
from functools import lru_cache

from PIL import Image

Image.MAX_IMAGE_PIXELS = 24_000_000


def run(*args, timeout=90):
    return subprocess.run(args, check=True, capture_output=True, timeout=timeout)


@lru_cache(maxsize=1)
def speech_model():
    from faster_whisper import WhisperModel
    return WhisperModel(os.environ["WHISPER_MODEL_DIR"], device="cpu", compute_type="int8", local_files_only=True)


def describe_frame(path, source, vision):
    with Image.open(path) as image:
        image.thumbnail((1500, 1500))
        buf = io.BytesIO()
        image.convert("RGB").save(buf, "JPEG")
    encoded = base64.b64encode(buf.getvalue()).decode("ascii")
    result = run("tesseract", str(path), "stdout", "-l", "eng+hin", "tsv")
    lines = {}
    for word in csv.DictReader(io.StringIO(result.stdout.decode()), delimiter="\t", quoting=csv.QUOTE_NONE):
        if word.get("text", "").strip():
            line = (word["block_num"], word["par_num"], word["line_num"])
            lines.setdefault(line, []).append(word)
    for words in lines.values():
        first = words[0]
        yield {"source": f"{source} · x={first['left']}, y={first['top']}",
               "text": " ".join(w["text"] for w in words)}
    yield {"source": source, "text": vision(encoded)}


def validate(path):
    if path.suffix != ".mp4":
        formats = {".jpg": "JPEG", ".png": "PNG", ".webp": "WEBP"}
        with Image.open(path) as image:
            if (image.format != formats[path.suffix] or image.width * image.height > Image.MAX_IMAGE_PIXELS
                    or getattr(image, "n_frames", 1) != 1 or path.stat().st_size > 5 * 1024**2):
                raise ValueError("Unsupported image")
            image.load()
        return None
    if path.stat().st_size > 25 * 1024**2:
        raise ValueError("Video exceeds size limit")
    with path.open("rb") as f:
        header = f.read(12)
    if header[4:8] != b"ftyp" or header[8:] == b"qt  ":
        raise ValueError("Expected MP4")
    probe = json.loads(run("ffprobe", "-v", "error", "-protocol_whitelist", "file", "-f", "mov",
                           "-show_format", "-show_streams", "-of", "json", str(path)).stdout)
    duration = float(probe["format"]["duration"])
    streams = probe["streams"]
    videos = [s for s in streams if s["codec_type"] == "video"]
    if (not 0 < duration <= 60 or len(videos) != 1 or len(streams) > 2
            or any(s["codec_type"] not in ("audio", "video") for s in streams)
            or videos[0]["width"] * videos[0]["height"] > 3840 * 2160):
        raise ValueError("Unsupported video dimensions, duration or tracks")
    # Decode the whole container before it can be approved, including tracks beyond a forged header duration.
    decoded = run("ffmpeg", "-nostdin", "-v", "error", "-xerror", "-protocol_whitelist", "file", "-f", "mov",
                  "-i", str(path), "-map", "0", "-t", "61", "-progress", "pipe:1", "-f", "null", "-")
    times = re.findall(rb"out_time_us=(\d+)", decoded.stdout)
    if not times or int(times[-1]) > 60_000_000:
        raise ValueError("Invalid decoded duration")
    return duration, any(s["codec_type"] == "audio" for s in streams)


def inspect(path, video, vision):
    if video is None:
        yield from describe_frame(path, "Image", vision)
        return
    duration, audio = video
    ffmpeg = ["ffmpeg", "-nostdin", "-protocol_whitelist", "file", "-f", "mov", "-i", str(path)]
    directory = path.parent
    result = run(*ffmpeg, "-vf", "select='isnan(prev_selected_t)+gte(t-prev_selected_t,0.95)+gt(scene,0.12)',scale='min(1200,iw)':-2,showinfo",
                 "-vsync", "vfr", "-frames:v", "96", str(directory / "frame-%03d.jpg"))
    times = [float(value) for value in re.findall(rb" n:\s*\d+.*?pts_time:([\d.eE+-]+)", result.stderr)]
    frames = sorted(directory.glob("frame-*.jpg"))
    gaps = [b-a for a, b in zip([0.0, *times], [*times, duration])]
    if not frames or len(times) != len(frames) or len(frames) >= 96 or max(gaps) > 1.25:
        raise ValueError("Incomplete frame coverage")
    if audio:
        wav = directory / "speech.wav"
        run(*ffmpeg, "-vn", "-ac", "1", "-ar", "16000", "-t", "60", str(wav))
        segments, _ = speech_model().transcribe(str(wav), beam_size=5)
        transcribed = False
        for segment in segments:
            if not math.isfinite(segment.avg_logprob) or segment.avg_logprob < -1:
                raise ValueError("Speech transcription uncertain")
            yield {"source": f"Speech {segment.start:.2f}–{segment.end:.2f}s", "text": segment.text}
            transcribed = True
        if not transcribed:
            raise ValueError("Audio track needs human inspection")
    for frame, stamp in zip(frames, times):
        yield from describe_frame(frame, f"Video {stamp:.2f}s", vision)

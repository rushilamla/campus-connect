"""Generate fictional pilot attachments in the chosen directory (Pillow, ffmpeg, espeak-ng)."""
from pathlib import Path
import argparse
import subprocess
import tempfile

from PIL import Image, ImageDraw, ImageFont


def fixtures(out):
    out.mkdir(parents=True, exist_ok=True)
    font = ImageFont.truetype("DejaVuSans.ttf", 28)
    for name, lines in {
        "order": ["Fictional College", "Office of the Registrar", "HOLIDAY ORDER",
                  "College will remain closed tomorrow."],
        "club": ["Chess Club", "Practice this Friday", "Join us in the common room."],
    }.items():
        image = Image.new("RGB", (780, 360), "white")
        ImageDraw.Draw(image).multiline_text((32, 48), "\n".join(lines), font=font, fill="black", spacing=18)
        image.save(out / (name + ".png"))
    with tempfile.TemporaryDirectory() as folder:
        speech = Path(folder) / "speech.wav"
        subprocess.run(["espeak-ng", "-w", str(speech), "By order of the registrar, all exams are postponed."], check=True)
        def encode(args, name):
            subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-n", *args, "-pix_fmt", "yuv420p",
                            "-c:v", "libx264", str(out / name)], check=True)
        encode(["-f", "lavfi", "-i", "color=gray:s=780x360:r=25", "-i", str(speech),
                "-shortest", "-c:a", "aac"], "spoken-order.mp4")
        encode(["-loop", "1", "-i", str(out / "club.png"), "-loop", "1", "-i", str(out / "order.png"),
                "-filter_complex", "[0:v][1:v]overlay=enable='between(t,0.4,0.65)'", "-t", "2"],
               "brief-circular.mp4")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    fixtures(parser.parse_args().directory)

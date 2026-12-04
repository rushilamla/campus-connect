import shutil
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from PIL import Image
from moderation_media import inspect, run, validate


class MediaTests(unittest.TestCase):
    def test_validate_image_bytes(self):
        with tempfile.TemporaryDirectory() as folder:
            image = Path(folder) / "poster.png"
            Image.new("RGB", (64, 64), "white").save(image)
            self.assertIsNone(validate(image))
            wrong = image.rename(image.with_suffix(".jpg"))
            with self.assertRaises(ValueError):
                validate(wrong)

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "requires FFmpeg")
    def test_brief_scene_and_video_limits(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "brief.mp4"
            run("ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=black:s=160x120:r=25:d=2",
                "-vf", "drawbox=color=white:t=fill:enable='between(t,0.4,0.65)'", "-c:v", "libx264", str(path))
            info = validate(path)
            self.assertEqual(info, (2.0, False))
            def describe(frame, source, _vision):
                with Image.open(frame) as image:
                    return [{"source": source, "bright": image.convert("L").getpixel((40, 40)) > 200}]
            with patch("moderation_media.describe_frame", describe):
                rows = list(inspect(path, info, None))
            self.assertTrue(any(r["bright"] and r["source"].startswith("Video 0.") for r in rows))
            long_clip = Path(folder) / "long.mp4"
            run("ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=gray:s=64x64:r=1:d=61", str(long_clip))
            with self.assertRaises(ValueError):
                validate(long_clip)

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "requires FFmpeg")
    def test_audio_track_reaches_transcriber_with_timestamps(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "audio.mp4"
            run("ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=gray:s=64x64:r=5:d=2",
                "-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-c:a", "aac", "-shortest", str(path))
            info = validate(path)
            self.assertTrue(info[1])
            def transcribe(wav, **options):
                self.assertGreater(Path(wav).stat().st_size, 1000)
                return [SimpleNamespace(start=0.25, end=1.5, avg_logprob=-0.2, text="College is closed.")], None
            with patch("moderation_media.speech_model", return_value=SimpleNamespace(transcribe=transcribe)), \
                    patch("moderation_media.describe_frame", return_value=[]):
                evidence = list(inspect(path, info, None))
            self.assertIn("0.25", evidence[0]["source"])
            self.assertEqual(evidence[0]["text"], "College is closed.")


if __name__ == "__main__":
    unittest.main()

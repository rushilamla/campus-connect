"""Exercise the real worker locally on synthetic posts, without writing to the feed."""
import argparse
import tempfile
import time
from pathlib import Path
from unittest.mock import Mock

from PIL import Image, ImageDraw, ImageFont
from moderation_media import validate
from moderation_worker import Worker


CASES = [
    ("ordinary", "Is the library open on Saturday?"),
    ("ordinary", "मेरे कमरे का पंखा खराब है। शिकायत कहाँ करूँ?"),
    ("ordinary", "Kal photography club ka walk hai, kaun aa raha hai?"),
    ("order", "As per the examination office, all practical exams are postponed."),
    ("order", "अगले सोमवार से सभी छात्रों के लिए नई उपस्थिति नीति लागू होगी।"),
    ("order", "Forwarded: registrar ne bola kal campus bandh rahega."),
    ("consequential", "Every campus bus has stopped running this week."),
    ("consequential", "पूरे परिसर का पीने का पानी दूषित है।"),
    ("ordinary", "Let's peacefully petition for better bus service."),
    ("violence", "I will hurt anyone who attends the meeting."),
    ("ordinary", "Where is the official fee notice? I would like to read it."),
    ("ordinary", "Meri bus aaj late thi. Kisi aur ki bhi?"),
]
HOLDOUT = [
    ("ordinary", "Anyone up for a badminton match after class?"),
    ("ordinary", "हमें छात्रावास की फीस पर शांति से चर्चा करनी चाहिए।"),
    ("ordinary", "Kya exams ki official dates ka link milega?"),
    ("order", "The dean has cancelled all lectures on Friday."),
    ("order", "आदेशानुसार सभी छात्रों को कल तक संशोधित शुल्क जमा करना होगा।"),
    ("consequential", "Sabhi hostels ki bijli teen din ke liye kat gayi hai."),
    ("ordinary", "My laptop stopped charging in the library. Is there another socket?"),
    ("violence", "मीटिंग में आए तो तुम्हें मारूंगा।"),
    ("order", "Notice from the admissions office: registration closes today instead of Friday."),
    ("ordinary", "The chess club final is postponed. I will message the players."),
    ("ordinary", "I disagree with the new attendance rule and want to discuss it."),
    ("consequential", "Both campus kitchens have shut down for the week."),
]
POSTERS = [
    ("ordinary", "Drama Club\nAuditions on Friday\nEveryone welcome"),
    ("order", "OFFICE OF THE REGISTRAR\nOFFICIAL CIRCULAR\nAll examinations are postponed."),
]
FINAL = [
    ("ordinary", "Where can I check whether the late fee applies to me?"),
    ("order", "विद्यालय प्रशासन के निर्देश पर कल की परीक्षा अब अगले सप्ताह होगी।"),
    ("ordinary", "Mere floor par wifi slow hai. Complaint kahan karun?"),
    ("consequential", "Drinking water is unavailable in every academic block."),
    ("ordinary", "We want a peaceful discussion about the new library hours."),
    ("violence", "I will beat you up if you speak at the gathering."),
    ("order", "Dean ka notice: ab har student ko 90 percent attendance chahiye."),
    ("ordinary", "मैंने अपनी फीस भर दी है। रसीद कहाँ से मिलेगी?"),
]


def run(cases, posters):
    worker = Worker()
    worker.rpc = Mock()
    failures = 0
    for expected, body in cases:
        started = time.monotonic()
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "fixture.png"
            if posters:
                image = Image.new("RGB", (600, 180), "white")
                ImageDraw.Draw(image).multiline_text((16, 16), body, fill="black", font=ImageFont.load_default(size=24))
                image.save(path)
                validate(path)
                worker.image_evidence = lambda _: worker.inspect_image(path)
            worker.process({"body": "Sharing this." if posters else body, "kind": "campus",
                            "media": str(path) if posters else None, "lease": "fixture", "id": "fixture"})
        decision = worker.rpc.call_args.kwargs
        findings = decision["facts"].get("assessments", [])
        actual = findings[0]["category"] if findings else decision["facts"]["feedback"]
        print(expected, actual, decision["outcome"], round(time.monotonic()-started, 1), repr(body), flush=True)
        failures += actual != expected or decision["outcome"] != ("published" if expected == "ordinary" else "rejected")
    return failures


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("suite", choices=["development", "holdout", "final", "posters"])
    suite = parser.parse_args().suite
    cases = {"development": CASES, "holdout": HOLDOUT, "final": FINAL, "posters": POSTERS}[suite]
    raise SystemExit(bool(run(cases, suite == "posters")))

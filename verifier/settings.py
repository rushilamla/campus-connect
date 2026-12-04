import json
from pathlib import Path

from engine import Thresholds


def calibrated():
    path = Path(__file__).with_name("thresholds.json")
    if path.exists():
        return Thresholds(**json.loads(path.read_text()))
    return Thresholds()

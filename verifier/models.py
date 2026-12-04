"""Pinned, local CPU inference. Model downloads are explicit in setup."""
import json
import os
from pathlib import Path

import torch
from transformers import AutoModel, AutoModelForSequenceClassification, AutoTokenizer

ROOT = Path(__file__).resolve().parent
PINS = json.loads((ROOT / "models.json").read_text())
CACHE = Path(os.getenv("VERIFIER_MODEL_DIR", Path(os.getenv("LOCALAPPDATA", Path.home() / ".cache")) / "campus-verifier-models"))


def download(names=None):
    from huggingface_hub import snapshot_download
    for name in PINS if names is None else names:
        repo, rev = PINS[name]
        snapshot_download(repo, revision=rev, local_dir=CACHE / rev, allow_patterns=[
            "model.safetensors", "config.json", "tokenizer*.json", "special_tokens_map.json",
            "vocab.txt", "*.model", "added_tokens.json"])


class Models:
    def __init__(self, names=("e5", "rank", "nli")):
        torch.set_num_threads(int(os.getenv("VERIFIER_THREADS", "4")))
        self.models = {}
        for name in names:
            path = CACHE / PINS[name][1]
            loader = AutoModel if name in {"e5", "mini"} else AutoModelForSequenceClassification
            self.models[name] = (AutoTokenizer.from_pretrained(path, local_files_only=True),
                                 loader.from_pretrained(path, local_files_only=True).eval())

    @torch.inference_mode()
    def embed(self, texts, name="e5", query=True):
        tokenizer, model = self.models[name]
        prefix = ("query: " if query else "passage: ") if name == "e5" else ""
        batch = tokenizer([prefix + t for t in texts], padding=True, truncation=True,
                          max_length=256, return_tensors="pt")
        hidden = model(**batch).last_hidden_state
        mask = batch.attention_mask.unsqueeze(-1)
        pooled = (hidden * mask).sum(1) / mask.sum(1).clamp(min=1)
        return torch.nn.functional.normalize(pooled).tolist()

    @torch.inference_mode()
    def scores(self, name, pairs):
        if not pairs:
            return []
        tokenizer, model = self.models[name]
        batch = tokenizer([p[0] for p in pairs], [p[1] for p in pairs], padding=True,
                          truncation=True, max_length=384, return_tensors="pt")
        logits = model(**batch).logits
        if name == "rank":
            return logits.flatten().tolist()
        labels = [model.config.id2label[i].lower() for i in range(logits.shape[1])]
        if set(labels) != {"entailment", "neutral", "contradiction"}:
            raise RuntimeError("Unknown NLI label mapping")
        return [dict(zip(labels, row)) for row in logits.softmax(-1).tolist()]


if __name__ == "__main__":
    download()

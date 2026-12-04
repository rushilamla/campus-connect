# Campus Connect notice verifier

A standalone CPU service for checking English and Roman Hinglish claims against 40 fictional MIET Jammu notices. The social app and real college announcements are separate. Open the local interactive API at http://127.0.0.1:8039/docs and use **POST /verify → Try it out**.

```json
{
  "message": "Sab years ke mid sem 5 Jan 2027 se start hain. Admit card compulsory hai."
}
```

The example yields two claims and the summary **False** because an official notice contradicts one part. The exam claim contradicts the third-year CSE notice; the admit-card claim has no official record in this corpus. Each evidence excerpt reproduces a complete short notice verbatim. A clarification has a null verdict and a specific question. Confidence describes the evidence decision, not the truth of a rumour.

## Local setup

**Campus Connect integration.** Open the Announcements tab and expand **Check a Forward**. Each check reads all currently approved announcement posts using the signed-in member's Supabase permissions. The Next.js server sends only those IDs, timestamps and bodies to the private inference endpoint. It reads them again on the next check, so publishing, editing, hiding, blocking and deleting take effect without a background import. Text inside attached photos is outside this search. When applicable live notices disagree for the same claim and audience, the latest publication time governs. Equally recent conflicting notices require clarification. The result labels each claim and dates its evidence.

Set the same private `CAMPUS_VERIFIER_TOKEN` in both server environments. On this machine it is in the app’s ignored `.env.local`; export that variable to the Python worker when restarting it. The local Next.js server defaults to the verifier at port 8039. For hosted use, deploy the Python worker on a CPU host with the three inference models and configure the Next.js server's `CAMPUS_VERIFIER_URL` to its HTTPS address. Neither value belongs in a public client variable. The standalone Swagger endpoint continues using fictional notices. The app never falls back to them when official announcements are missing or the service is down.

From this directory, use Docker with Linux containers and a Python 3.12 virtual environment. Bind the API to loopback for this unauthenticated prototype. Running the following commands creates an independent named Docker volume and uses localhost port 55439.

```sh
docker compose up -d --wait
python -m venv .venv
```

Activate the virtual environment (PowerShell: `.\.venv\Scripts\Activate.ps1`; Linux/macOS: `source .venv/bin/activate`), then run:

```sh
python -m pip install -r requirements.txt
python models.py
python corpus.py
python -m uvicorn app:app --host 127.0.0.1 --port 8039
```

On Windows or Linux, CPU-only PyTorch can be installed first with `python -m pip install torch --index-url https://download.pytorch.org/whl/cpu`. On this development machine the prepared interpreter is at `$env:LOCALAPPDATA/campus-verifier-venv/Scripts/python.exe`. Model files are cached under `campus-verifier-models` in local application data on Windows or `~/.cache` elsewhere. Override with `VERIFIER_MODEL_DIR` when appropriate. All four models use immutable revisions in `models.json`; setup downloads weights, inference uses only local files. The API loads E5, the reranker and NLI once per process. The benchmark also loads the MiniLM embedding baseline. The default CPU thread count is four (`VERIFIER_THREADS`).

To stop the database while keeping its data, run `docker compose stop`. Seeding is transactional and repeatable. The database connection is fixed to this local verifier database and never uses Campus Connect credentials. Logs contain timing and verdicts, not submitted text. Model or database outages produce HTTP 503. Blank or oversized messages produce HTTP 422.

## Decision policy

English official notices carry a stable ID, event family, audience, issue time, fictional academic term and optional explicit predecessor. Preserve the original forward and check each interpreted claim separately. Supply `original_message_date` as an ISO date in the Asia/Kolkata calendar when quoting a relative date. The fictional academic calendar uses January–June (H1) and July–December (H2). A dated “last semester” question selects the preceding term; an undated one requests clarification.

1. Apply phrase-level Hinglish rules for negation, dates, rupees and common shorthand. Search normalized words using English Postgres full-text search. Embed the original claim using E5's query prefix, against passage-prefixed notices. Fuse up to 20 results from each method with reciprocal rank fusion (k=60).
2. Rerank 20 candidates and retain five. Inspect same-event, same-scope siblings for competing notices or explicit corrections. Count retrieval recall **before** looking up siblings. The reranker estimates relevance; DeBERTa scores the English claim against the original notice as premise.
3. Compare amounts, dates, rooms, times, audience and postponement. A narrower notice can disprove a universal claim. Superseded evidence requires a linked replacement, and conflicting current notices can produce a clarification. The prototype relies on short, explicit facts; see the failure cases in the evaluation.
4. Confidence bands are heuristics. “High” requires strong model agreement and structured evidence. “Low” accompanies abstention or insufficient indexed evidence. A missing record says nothing about notices outside the fixture database.

## Verification and evaluation

```sh
python -m unittest -v
python acceptance.py
python evaluate.py
```

Run the acceptance checks with the API running. The evaluation connects directly to the database and model pipeline. It calibrates NLI thresholds on development families, penalizing a false Match twice, and writes `thresholds.json`. It evaluates identical held-out forwards across six configurations without reusing query results. `evaluation.json` includes accuracy, unweighted four-verdict macro-F1, gold-evidence Recall@5, coverage, false Matches, separate language results, warmed pipeline median/p95 time, hardware, model initialization time, and failure IDs. Pipeline timings exclude HTTP transport. The raw-text comparison bypasses normalization in retrieval/reranking/decision text, while retaining common segmentation and ambiguity checks. Both vector-only models are evaluated with the same decision policy. A null clarification counts toward accuracy if labelled as such and reduces coverage. Per-language results on this small set are descriptive.

**Data provenance and review.** The supplied labels are provisional, authored for this prototype. No independent human agreement score has been asserted. Person A owns data and search, Person B owns interpretation and inference. Both can independently label blind worksheets from `python review_labels.py --blank` using `data/notices.jsonl`, without consulting answers. Compare the completed JSONL files with `python review_labels.py --compare A.jsonl B.jsonl` and adjudicate every disagreement before a reviewed release. Keep each event family in one split. After adjudication, explicitly version the revised labels and replace `data/labels.sha256` before rerunning calibration. Do not tune on the published held-out failures.

The dataset contains repeated English/Hinglish paraphrases and a small number of examples per family. The service cannot verify images, voice notes, missing notices, campus hearsay or arbitrary Hinglish idioms. Tricky conjunctions, slang, implied audiences, eligibility exceptions and temporal expressions can still lead to a missed or wrong verdict. Real student use needs independent review and representative, consented and de-identified data.

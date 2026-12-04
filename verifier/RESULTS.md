# Fictional notice benchmark

The default hybrid-plus-reranker pipeline classified 32 of 34 held-out claims correctly. The 32 held-out forwards belong to eight event families. Calibration used the other 64 forwards and selected 0.90 for both NLI thresholds. Four of the 34 held-out claims explicitly require clarification. Coverage was 88.2%, with zero false Matches in this sample. The four-verdict macro-F1 was 0.938. The fixture labels await independent human review.

| Pipeline | Accuracy | Macro-F1 | Recall@5 | Median ms | p95 ms | English accuracy | Roman Hinglish accuracy |
|---|---:|---:|---:|---:|---:|---:|---:|
| keyword-e5-normalized | 0.941 | 0.938 | 1.0 | 276.2 | 405.5 | 1.0 | 0.882 |
| vector-e5-normalized | 0.882 | 0.871 | 0.933 | 296.0 | 432.4 | 1.0 | 0.765 |
| hybrid-e5-normalized | 0.941 | 0.938 | 1.0 | 380.1 | 576.1 | 1.0 | 0.882 |
| rerank-e5-normalized | 0.941 | 0.938 | 1.0 | 396.0 | 713.4 | 1.0 | 0.882 |
| rerank-e5-raw | 0.794 | 0.785 | 1.0 | 380.7 | 640.0 | 0.941 | 0.647 |
| vector-mini-normalized | 0.971 | 0.961 | 1.0 | 247.6 | 316.2 | 1.0 | 0.941 |

These are end-to-end decision pipelines with different retrieval configurations. Even the keyword-only retrieval configuration uses the same downstream rules and NLI. Recall measures supporting or corrective notices retrieved before same-event evidence expansion. The miniature corpus uses repeated terminology, and all runs share the same cases. Reranking produced no aggregate accuracy improvement over normalized keyword search here. The MiniLM vector baseline had the best observed accuracy; this run gives no evidence for an E5 advantage.

**Observed failures of the default pipeline**

- The unseen spelling “Supplementry exam postpone nahee hua” returned no official record. The correct notice confirmed that the exam had not been postponed.
- The Hinglish library reopening claim received a false contradiction citing the semester registration notice. Both referred to an opening date, and the verifier failed to distinguish the events. Correct evidence was present in the top five in both failure cases. Finding the right notice and selecting the right verdict are separate problems.

**Timing.** Windows 11, Intel Core i5-1155G7, four CPU inference threads, localhost PostgreSQL in Docker. The benchmark initialized four locally cached models in 1.71 s after imports. A separate fresh API process took 22.87 s to become ready and 23.75 s from launch to its first successful HTTP verdict with models already downloaded and the benchmark also running. Warm pipeline timings above exclude HTTP transport and client rendering.

The English and Hinglish groups each contain only 17 claims. Published percentages describe these fixtures. The API acceptance checks exercise some of the same scenarios, so they provide regression coverage rather than independent evidence of real-campus accuracy.

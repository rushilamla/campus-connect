# Campus moderation pilot

## Text publication policy

| Submission | Decision |
| --- | --- |
| Greetings, routine discussion, criticism, peaceful organizing, a genuine question, or a personal observation | Publish when the account is eligible. |
| An assertion or forward of an official college directive | Only a designated announcer may publish it in Announcements. Asking where to find a notice is ordinary discussion. |
| Consequential campus news presented as fact | Require support from a current, approved campus announcement. A citation must support the actual claim. |
| A credible threat or encouragement of violence | Decline and explain the violence policy. A person reporting or condemning a threat is assessed on their own words. |
| An ambiguous campus-wide claim | Ask for clarification or an official source. A technical failure returns a retry response. |

The fast text service retrieves ordinary and restricted examples from `text_reference.json`.
It evaluates the full message and its clauses. Familiar ordinary messages can pass directly.
The worker also recognizes bounded, complete help requests describing a threat received
by the author. Extra text sends the submission through the normal classifier.
For close matches, possible restrictions, and contextual replies, the text worker reads the
submission together with contrasting examples. The parent post supplies context only.
A context decision selects a numbered passage from the submitted text. For a possible
threat, the worker checks whether the author threatens someone or reports a threat made
by somebody else. A weak match by
itself is insufficient to assign a policy violation. Publication still passes through the
existing source, channel, and account checks.

`text_policy_holdout.json` contains independent synthetic cases in English, Hindi, and
Hinglish. Run `python evaluate_text_policy.py` against a staged text service and worker
with both JSON files alongside the script. It uses real inference and replaces the
database decision write with a mock. Use `python evaluate_text_policy.py text_policy_release_cases.json`
to run the separate 12-message release check. The 36-message comparison set includes
cases used during development. Keep new release cases apart from examples used in prompts.
Report harmless posts blocked and restricted posts
published separately, and inspect checker errors before interpreting either rate.
Older showcase suites contain examples that also appear in the reference set and should
be used as regressions rather than independent accuracy estimates.

Use a staging Supabase project or a local Supabase stack with separate test accounts. Point a Vercel preview at that database. The migration immediately revokes the old browser and server insert permissions. Deploy the queue and worker on staging first, then the matching web build. Coordinate the database and app cutover when promoting. Existing published posts retain their IDs and visibility.

## Campus worker

Use a college-managed Linux workstation or VM with Docker Compose, disk for the local models, and sufficient memory to run two warm inference services and the notice verifier together. Benchmark the pilot workload on that machine. Only the worker needs outbound access to staging Supabase. Model acquisition needs internet access during setup. The compose file exposes no inference ports.

1. Apply the repository migrations in order to staging. Keep both settings in `moderation_settings` false. Create test student, announcer and moderator accounts.
2. On the campus host, configure `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CAMPUS_ORIGIN` (the preview origin), and a shared random `CAMPUS_VERIFIER_TOKEN` in the worker environment. Keep the service credential on the worker. Set `MODERATION_LISTEN_DSN` to a direct or session-pool PostgreSQL connection with TLS, using a dedicated login with database CONNECT permission. It only listens for wake-ups. Use a separate process and inference service per lane so image work cannot occupy the text worker.
3. From the verifier directory, build and start the internal services. Model downloads occur during setup. Use locally served weights and record the tested image and model digests before promotion.

```sh
docker compose -f compose.moderation.yaml up -d --build inference text-inference notices
docker compose -f compose.moderation.yaml exec inference ollama pull gemma3:4b
docker compose -f compose.moderation.yaml build worker
docker compose -f compose.moderation.yaml run --rm worker python pilot_moderation.py
docker compose -f compose.moderation.yaml up -d worker text-worker
```

4. Deploy a web preview from this checkout. Writers can track private submissions from their profile, edit, withdraw or appeal. Moderators inspect the original media and evidence in Moderation. A request for clarification appears with the moderator’s reason in the author's status view. Submitting a revision invalidates the old scan. With auto_release disabled, proposed releases enter pilot review. Declines go straight to the author. Enable auto_release on isolated staging to test the live posting experience.

## Acceptance

The Azure showcase uses Qwen 2.5 3B for decisions and Moondream with English/Hindi Tesseract OCR for images. To reproduce it, set `MODERATION_MODEL=qwen2.5:3b` and `MODERATION_VISION_MODEL=moondream`, then pull both names into the shared Ollama model volume. Run the following from the verifier directory on the host. These checks exercise the worker and local inference without writing posts.

```sh
for suite in development holdout final; do
  docker compose -f compose.moderation.yaml exec -T text-worker python - "$suite" < showcase_checks.py
done
docker compose -f compose.moderation.yaml exec -T worker python - posters < showcase_checks.py
docker compose -f compose.moderation.yaml exec -T text-worker python - < context_checks.py
```

Run the SQL suites in `supabase/tests` on disposable staging. Exercise the real Storage API with two member sessions, an active announcer and a moderator. While a submission is pending, verify that another member cannot list or sign the attachment or see any post, reply, trend, profile activity, or count. Verify retries yield one published ID. Test a worker interruption and verify the held or checking status. Test withdrawal during processing and after appeal. Test a suspension before release.

Have campus reviewers label the examples in `moderation_examples.json` and run the model evaluation above. Include local phrasing and dialects from pilot testers. Seed an old exam notice plus its superseding correction. Check a plain question linking to the current notice, a misquoted link, an expired notice, and an external look-alike link. Check the dated sources in the review panel.

Attach an ordinary club poster and an image of an unofficial order using the same neutral caption. Confirm that image checking starts on selection, only the club poster passes, and editing the caption triggers a fresh combined decision. Test a peaceful meeting, a threat, an unreadable image, a 5 MB limit violation and an MP4. New video uploads are disabled in the picker and database. Previously published attachments remain readable.

To test latency, run text and image submissions concurrently. Record the browser Performance measures `campus.text.decision` and `campus.image.decision` from tapping Post to receiving the result. Group by type and report the 95th percentile and retry rate against the sample size. Repeat with a cold worker and a busy image lane. The composer stops a still-pending check after a 15-second decision window; the database invalidates its lease and returns the winning result if publication already committed. A network outage can delay receipt; My submissions holds the authoritative status.

## Promotion and monitoring

Invite only pilot accounts to staging. Review model proposals, released samples and reported misses. Enable automatic decisions by updating the single `moderation_settings.auto_release` value after campus sign-off. Turning automatic decisions off returns subsequent scans to human review. Keep the queue gate in place during outages.

Use the following queries in an administrator session. Compare published-content reports against the original submission decision to record confirmed misses. Review reversals can include new evidence.

```sql
select state, count(*), max(now()-changed_at) as oldest
from public.submissions group by state;

select count(*) as incomplete_scans from public.audit_log
where target_type='submission' and details->'evidence'->>'feedback'='retry';

select count(distinct a.target_id) as appealed_then_released
from public.audit_log a join public.audit_log b on b.target_id=a.target_id
where a.target_type='submission' and a.action='appeal'
  and b.target_type='submission' and b.action='published' and b.created_at>a.created_at;
```

Workers reclaim expired leases and return technical failures to the author for retry. The cleanup loop locks expired rejected or withdrawn media before removing it through the Storage API. Appeals awaiting review pause expiration. Cleanup retries failed deletes, removes media of deleted published posts, and reclaims abandoned uploads after two days. Previously issued signed URLs expire on the existing five-minute schedule.

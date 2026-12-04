# Campus Connect

A private college community built with Next.js App Router, TypeScript, Tailwind, and Supabase. Members sign in with an email code and participate under a permanent handle.

## Run locally

1. Install Node 22.14 or newer and run `npm ci`.
2. Create a development Supabase project. Apply the SQL files in `supabase/migrations` in numeric order using the SQL editor. Apply `supabase/seed.sql` only to development. The example domains are placeholders. To receive real test messages, configure narrow rules covering mailboxes you control.
3. Enable email authentication and confirmation. Set the **Magic Link** and **Confirm signup** email templates to include the one-time code `{{ .Token }}`. Use the same code flow for new and returning members. Configure SMTP and a verified sender for real recipients.
4. Copy `.env.example` to `.env.local`. Supply the project URL and publishable key. Start with `npm run dev` and open [localhost](http://localhost:3000). The server-side [connection check](http://localhost:3000/api/health) returns HTTP 200 with `connected: true` when the database function is reachable.
5. Sign in with separate student and staff accounts. After onboarding, an administrator can change a designated staff profile’s role to `announcer` and the owner's role to `moderator` in Supabase. Role assignment uses the profile UUID. Keep email addresses in Auth.

## Verify

Run `npm run lint`, `npx tsc --noEmit`, and `npm run build`. Run `supabase/tests/member_access.sql` using a database administrator connection against a disposable Supabase development project. The test creates fixtures, switches to ordinary database roles and rolls back.

Use two browser profiles to exercise OTP, one-time handle selection, cross-user posts and comments, like/unlike, and deletion. Check Campus and Announcements separately, including a second page after a new post arrives. Attach JPEG, PNG and WebP samples, then try an oversized file. Report a reply and confirm the moderator sees both reply and parent. Check a hidden or blocked post by direct link and confirm that fresh image URLs cannot be issued. Previously issued image links expire after five minutes.

## Vercel release and pilot

Use a separate production Supabase project. Apply the migrations and add confirmed, non-overlapping campus email patterns to `email_rules` with student or staff roles. An empty rules table closes enrollment. Never copy the development seed to production.

Import the repository into Vercel as a Next.js project, or deploy the project directory with the authenticated Vercel CLI. Configure both public environment variables for the intended environment and redeploy after changing them. Set the production domain as the Supabase Site URL and allow the exact production redirect URL. Verify production SMTP, sender identity and both OTP templates.

Check the health endpoint and run the browser walkthrough using real student and staff mailboxes. On a phone, install the app from the browser and test login, image posting, thread navigation and moderation. Invite 5–10 campus testers once these checks pass. Record device, browser, steps and observed behavior for pilot issues.

## Direct messages

Open `/messages` to start a one-to-one chat by handle. In **Messages → Settings**, members can receive new chats directly, require a request, or close new chats. **Stop messages** pauses one conversation in both directions. **Block account** also applies the campus account block. Receipts appear only when both participants enable them.

Migration `005_direct_messages.sql` creates private storage and the participant-authorized messaging functions. Supabase Realtime publishes only the member’s own change signal. Clients fetch message content through membership-checked functions. Reported messages appear in Moderation and decisions are audited. Run `supabase/tests/direct_messages.sql` on a test database after applying the migrations to exercise member, moderator, suspended and anonymous permissions.

## AI post drafting

For private post and reply submission, moderator review, and the campus media worker, see the [moderation pilot guide](verifier/MODERATION.md).

Create a Gemini API key in [Google AI Studio](https://aistudio.google.com/apikey) for a project on the free tier. Set `GEMINI_API_KEY` in `.env.local`, restart Next.js, and set the same server-only variable in the deployment environment before redeploying. Campus Connect uses Gemini 3.1 Flash-Lite. Availability, quotas, and data use follow [Google’s Gemini API free-tier terms and pricing](https://ai.google.dev/gemini-api/docs/pricing).

Voice typing uses the browser’s speech recognition service and works independently of the Gemini key. Allow microphone access on HTTPS or localhost in a supported browser.


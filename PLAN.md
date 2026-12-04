# PLAN: build order for version 1

## How to work (read this first)
For EVERY step below:
1. Run `/clear` to start with a fresh session.
2. Press Shift+Tab until plan mode is on. Paste the step's prompt. Read the plan. Fix it if needed, then approve.
3. Let Claude build it. Ask it to run lint, type check and build, and show the output.
4. Do the "Done when" checks yourself, in the browser.
5. If everything works: `git add -A` then `git commit -m "<message>"`. Then go to the next step.
6. If something breaks: see "When something breaks" in CLAUDE.md. After two failed fixes, `/clear` (or `git reset --hard` to the last commit) and write a new, more specific prompt.
Never start the next step with the current one broken.

---

## Step 0: Preparation (you do this, not Claude)
- Install Node.js (LTS), Git and Claude Code.
- Create a private GitHub repo. Create a free Supabase project and a Vercel account.
- Find out the real student and staff email formats and write them in SPEC.md section 8.
- Create the project folder, put `CLAUDE.md`, `SPEC.md`, `PLAN.md` and `.env.example` in it, run `git init`, and make the first commit.
**Done when:** the folder is on GitHub with those four files, and Claude Code opens in it.

## Step 1: Scaffold and connect
Prompt: "Read CLAUDE.md, SPEC.md and PLAN.md. Do ONLY Step 1: create the Next.js app (TypeScript, Tailwind, App Router) in this folder, install the Supabase packages, set up the Supabase client files, and add a simple home page that shows 'Connected' if it can reach Supabase. Make sure .env.local is in .gitignore."
**Done when:** `npm run dev` shows the page with "Connected", `npm run build` passes, `.env.local` is not tracked by git.
Commit: `step 1: scaffold and supabase connection`

## Step 2: Database and security rules (before any screens)
Prompt: "Do ONLY Step 2. Write SQL migration files in supabase/migrations/ for all tables, the signup trigger that rejects emails not matching email_rules and sets the role, and every Row Level Security rule in SPEC.md sections 5 and 6, plus the post-images storage bucket and its rules. Explain each file in plain English. Do not touch the app code."
You run the SQL in the Supabase SQL editor, in order.
**Done when:** tables exist, and a test insert of a non-college email is rejected. Add two test rows to `email_rules` first.
Commit: `step 2: database schema and RLS`

## Step 3: Login
Prompt: "Do ONLY Step 3: a /login page with email one-time-code (or magic link) login, session handling for Next.js with @supabase/ssr, a logout button, and a redirect to /login when logged out."
**Done when:** a college test email can log in and out. A non-college email gets a clear error. A `profiles` row with the right role appears for the new user.
Commit: `step 3: login`

## Step 4: Onboarding
Prompt: "Do ONLY Step 4: after first login, if the profile has no handle, send the user to /onboarding to pick one, with the rules from SPEC.md. Show a clear error if it is taken."
**Done when:** a new user must pick a handle. Handles are unique and cannot be changed afterwards.
Commit: `step 4: onboarding`

## Step 5: Posts and the feed
Prompt: "Do ONLY Step 5: the Campus feed page with a create-post box (text only for now), newest first, load more with pagination, delete my own post. Mobile-first layout."
**Done when:** two users in two browsers see each other's posts. User B cannot delete User A's post.
Commit: `step 5: posts and feed`

## Step 6: Likes and comments
Prompt: "Do ONLY Step 6: like and unlike a post, a post page with comments, add and delete my own comment, with counts."
**Done when:** counts update, and a user cannot like the same post twice.
Commit: `step 6: likes and comments`

## Step 7: Announcements and badges
Prompt: "Do ONLY Step 7: an Announcements tab that shows kind = announcement posts, a post box shown only to announcers, a 'Staff' badge and an 'Official' badge on posts, and a disabled 'Trending (coming soon)' tab."
You set one test account to `announcer` in the Supabase dashboard.
**Done when:** the announcer can post an announcement. A student cannot, even by calling the API from the browser console. Badges show correctly.
Commit: `step 7: announcements and badges`

## Step 8: Images
Prompt: "Do ONLY Step 8: attach one image to a post (jpeg, png, webp, max 5 MB) stored in the post-images bucket, shown with signed URLs."
**Done when:** images appear in the feed. A wrong file type or an oversized file is rejected with a clear message.
Commit: `step 8: image posts`

## Step 9: Reports, blocks and the moderator page
Prompt: "Do ONLY Step 9: report buttons on posts and comments, a block-user action that hides that user's posts for me, and a /moderation page (moderators only) that lists open reports, lets me hide a post or suspend a user, and writes every action to audit_log."
You set your own account to `moderator` in the dashboard.
**Done when:** a report reaches the moderator page. Hiding a post removes it from the feed. The audit log records the action. A normal user cannot open /moderation.
Commit: `step 9: reports and moderation page`

## Step 10: Polish and PWA
Prompt: "Do ONLY Step 10: loading, empty and error states on every screen, a clean mobile layout, and PWA basics (manifest and icons) so the app can be installed on a phone."
**Done when:** the app feels usable on a phone, and the install prompt works.
Commit: `step 10: polish and pwa`

## Step 11: Deploy and test with people
- Deploy to Vercel. Add the environment variables there. In Supabase, add the live URL to the allowed redirect URLs.
- Set up proper email sending for login codes (the built-in Supabase email is heavily rate-limited), for example with Resend.
- Test with 5 to 10 friends. Write down every bug and confusing screen.
**Done when:** SPEC.md section 9 is fully true on the live site.
Commit: `step 11: deployed`

---

## After version 1 (not now)
Text and image moderation, trending, rumour labels, crisis mode, video, push notifications, the "Is this real?" checker. Start each as its own plan, in the same way.

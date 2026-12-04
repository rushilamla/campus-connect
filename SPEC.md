# SPEC: Version 1 (the skeleton)

## 1. What we are building
A private social app for one college campus (working name TBD). Only people with college email addresses can join. Students post and talk under public handles. Staff with official email addresses get a badge, and designated announcers post official notices in a separate Announcements tab.

Version 1 is the skeleton only: sign-up, feed, posting, interacting, announcements, and basic reporting. No AI yet.

## 2. Users and roles
| Role | Who | Can do |
|---|---|---|
| student | anyone with a student email | post, comment, like, report, block |
| staff | anyone with a staff email | same as student, plus a "Staff" badge |
| announcer | chosen staff members | post in Announcements, shown with an "Official" badge |
| moderator | the project owner for now | see reports, hide posts, suspend users, see the audit log |

- Role is set automatically at sign-up from the email address (see `email_rules`). Students cannot pick or change their role.
- `announcer` and `moderator` are assigned manually in the Supabase dashboard in v1.

## 3. Features IN version 1
1. Sign up and log in with a college email only. Non-college emails are rejected ON THE SERVER (a database rule or auth hook), not just in the UI.
2. Onboarding: the user picks a public handle (3 to 20 characters: letters, numbers, underscore; unique; cannot be changed later).
3. Campus feed: newest first, paginated. Create a post (text up to 500 characters, optional image), delete your own post.
4. Likes and comments (comments up to 300 characters). Delete your own comment.
5. Announcements tab: read by everyone, posted only by `announcer` accounts. Badges shown on posts from staff and announcers.
6. Report a post or comment. Block a user (their posts stop showing for you).
7. Moderator page: list of open reports, hide a post, suspend a user, and an audit log of every moderator action.
8. A disabled "Trending" tab marked "coming soon".
9. Mobile-first layout, installable as a PWA.

## 4. OUT of scope for version 1 (later)
AI moderation (text and image), trending and rumour labels, crisis mode, video uploads, push notifications, direct messages, mute, multiple campuses, the "Is this real?" checker.

## 5. Data (tables)
- `email_rules`: `pattern` (SQL LIKE pattern on the email, e.g. `%@students.example.edu`), `role`. A signup is rejected if no rule matches.
- `profiles`: `id` (= auth user id), `handle` (unique, empty until onboarding), `role`, `status` (`active` or `suspended`), `created_at`. Contains NO email.
- `posts`: `id`, `author_id`, `kind` (`campus` or `announcement`), `body`, `image_path` (optional), `status` (default `approved`; moderation will use `pending`, `held`, `blocked` later), `created_at`.
- `comments`: `id`, `post_id`, `author_id`, `body`, `status` (default `approved`), `created_at`.
- `likes`: `post_id`, `user_id`, `created_at` (one like per user per post).
- `blocks`: `blocker_id`, `blocked_id`.
- `reports`: `id`, `reporter_id`, `post_id` or `comment_id`, `reason`, `status` (`open` or `resolved`), `created_at`.
- `audit_log`: `id`, `actor_id`, `action`, `target_type`, `target_id`, `details`, `created_at`. Insert-only: nobody can edit or delete rows through the app.
- Storage bucket `post-images`: private. Only logged-in users upload (into their own folder), images only (jpeg, png, webp), max 5 MB. Show images with short-lived signed URLs.

## 6. Access rules (Row Level Security)
- Anyone logged in can read `profiles` (handle, role, status only).
- A user can set their own handle once, and cannot change their own role or status.
- Posts: anyone logged in can read posts with status `approved`, and their own posts. Inserting `kind = 'campus'` is allowed for active users. Inserting `kind = 'announcement'` is allowed ONLY for the `announcer` role. A user can delete only their own posts.
- Comments and likes follow the same pattern.
- Reports: anyone can create one. Only moderators can read them.
- `audit_log`: moderators can read. Rows are written only by trusted database functions. No updates, no deletes.
- Suspended users cannot post, comment or like.
- A user's email is visible to nobody through the app.

## 7. Screens
`/login`, `/onboarding`, `/` (feed with tabs: Campus, Announcements, Trending (disabled)), `/post/[id]` (post with comments), `/moderation` (moderators only).

## 8. Open items (I must fill in)
- The real student and staff email formats (for `email_rules`).
- Whether the college email works with Google or Microsoft sign-in. Until known, use email one-time-code or magic-link login, which works with any email provider.
- App name and logo.

## 9. Version 1 is DONE when
- Two test users with different roles can sign up, pick handles, post, like, comment and see each other's posts.
- A student cannot create an announcement, even by calling the API directly.
- A non-college email cannot sign up.
- A reported post shows up for the moderator, who can hide it, and the action appears in the audit log.
- `npm run build` passes and the app is deployed and usable on a phone.

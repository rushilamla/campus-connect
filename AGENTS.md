<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Feature navigation and updates

Build features inside the existing campus layout by default. Create a separate page only when the feature needs its own destination. Give that destination a URL that supports direct links and browser Back and Forward, and open it through client-side navigation.

Keep the navigation visible and interactive while data loads. Show loading, success, and error states in the affected panel. Apply CRUD changes in place and restore the item or draft if a write fails.

Use a full document reload only when the flow requires a fresh document and a client-side transition or targeted data update cannot complete it. Document the reason at the call site.

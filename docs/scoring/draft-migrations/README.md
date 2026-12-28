# Draft migrations (not applied)

Proposals for review only. They are outside `supabase/` and end in
`.sql.draft`, so nothing will apply them, and none has been run anywhere.
GameSpeed's Supabase project was paused when this was written, so only the
repository's `supabase/*.sql` files were read.

| File | What it is |
| --- | --- |
| `20270115000000_gamespeed_ranked_attempts.sql.draft` | A server-written `ranked_attempts` table and closed switches; `user_rounds` unchanged |
| `20270115000000_gamespeed_ranked_attempts.rollback.sql.draft` | Undo, which refuses if any ranked attempt exists |
| `20270115000000_gamespeed_ranked_attempts.staging-tests.sql.draft` | Integrity and authorization checks for a staging database, rolled back at the end |

Applying the table alone ranks nothing: no code writes to it, and a server
function to issue and check attempts is a later, separate change. See
`docs/scoring/ranked-camera-competition.md`, sections 4, 5 and 9.

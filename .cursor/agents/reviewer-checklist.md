# Reviewer checklist (Goob)

Optional depth for `.cursor/agents/reviewer.md` on full/deep reviews. Cite files;
skip items outside the active goal’s blast radius.

## Auth and ownership

- [ ] Mutating ad routes enforce owner identity; never trust client-supplied user id
- [ ] Locked / banned users get an explicit locked message on login (no silent 401-only)
- [ ] Session / Bearer paths reject unauthenticated access where required
- [ ] Admin routes require elevated role (`require-admin` or equivalent)

## Ads lifecycle

- [ ] Status transitions match architecture (`pending_moderation`, `active`, `inactive`, `sold`, `recently_deleted`, `removed`)
- [ ] Soft-delete restore window and purge behavior still hold
- [ ] Partial sell decrements qty; zero → `sold`; `sold` not editable (replicate only)
- [ ] Failed guidelines → not publicly browseable

## Messaging / realtime

- [ ] Thread access limited to participants
- [ ] WS upgrade / first-message auth cannot be skipped
- [ ] Presence is connection-based only (no fake last-seen)
- [ ] Unread totals derived from persisted read-state + live updates

## Payments / featuring (when in scope)

- [ ] Featuring activates only after successful payment attempt
- [ ] Payment method adapters selected by admin-configured method, not hardcoded mobile logic
- [ ] Offline / connectivity failure surfaces before charge submit

## Admin

- [ ] Appeals approve/reject update ad status correctly
- [ ] No privilege escalation via mobile session cookies into admin routes

## Tests and docs

- [ ] Touched `@goob/api` / `@goob/mobile` have green package `test` scripts
- [ ] Architecture verify bullets and §3 Current state match what shipped
- [ ] No docs vs code drift in `AGENTS.md` or package AGENTS for the touched area

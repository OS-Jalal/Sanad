# Sanad 2, Phase 4 (install and upkeep) Plan

**Spec:** `docs/superpowers/specs/2026-12-25-sanad-v2-design.md`

**Decisions:**
- `npm run backup -- <file>` copies the database while the server runs (`VACUUM INTO`); `npm run restore -- <file>` (server stopped) keeps the replaced database beside it. An existing target is never overwritten.
- Calendar feed: `GET/POST/DELETE /api/feed`; `GET /feed/<token>.ics` without sign-in shows only that person's folders. The token is stored hashed; a new password revokes it; an inactive user's link stops.
- Database version 3 adds `feeds`.
- Install on phones: a web app manifest and icons. No service worker, so nothing is stored on the device.
- `Dockerfile` and `compose.yaml` with the OCR tools. `docs/api.md`. READMEs and pictures updated. Version 2.0.0.

- [x] 1. Feed and migration
- [x] 2. Backup and restore
- [x] 3. Manifest and settings page
- [x] 4. Docker, docs, pictures

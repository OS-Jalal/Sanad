# Sanad 2, Phase 1 (team foundation) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Roles, user management, folders with access control, activity log, safer sign-in and per-document indexing.

**Architecture:** `Store` gains users with roles, folders and events; SQLite is upgraded in place with a versioned migration. One `Library` object holds parsed documents and the search index, and every document route asks it for what a user may see.

**Tech Stack:** Node ≥ 22.18, Hono, `node:sqlite`, zod. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-25-sanad-v2-design.md`

## Global Constraints

- Node.js 22.18 or newer; TypeScript runs without a build step (erasable syntax only).
- `server/app.ts` and everything it imports uses web standards only: the demo runs it in the browser.
- Existing data must survive the upgrade; a backup is written before the schema changes.
- Nothing leaves the server without explicit configuration.
- Existing tests, `npm run typecheck` and both e2e runs stay green. Folder access has its own tests.

## Review Focus

- A user who may see no document asks, lists facts or downloads the calendar: empty result, never everything.
- A request naming a hidden document or folder: the same 404 as a missing one.
- Opening an upgraded database a second time: no second migration, no lost data.
- An admin demotes or deactivates themselves: refused, so an admin always remains.
- Deleting a folder that still holds documents: refused.

---

### Task 1: Roles, folders, events in the stores, with migration

**Files:** Modify `server/store.ts`, `server/sqlite.ts`, `server/user.ts`, `web/src/demo.ts`, `test/api.test.ts`; create `server/migrate.ts`, `test/store.test.ts`.

**Produces:**
```ts
type Role = 'admin' | 'editor' | 'reader';
interface User { id: number; name: string; password: string; role: Role; active: boolean }
interface Doc { id; name; size; added; by; pages; folder: string }
interface Folder { id: string; name: string; everyone: boolean; members: number[] }
interface Activity { at: number; user: string; action: string; target: string }
const PUBLIC: Folder  // { id: 'public', name: 'همگانی', everyone: true, members: [] }
// Store, in addition to today's methods
users(): User[]                                   // by name
saveUser(name: string, password: string, role: Role): User   // create, or reset password + role, reactivate, end sessions
updateUser(id: number, change: Partial<Pick<User, 'password' | 'role' | 'active'>>): boolean
dropSessions(userId: number, except?: string): void
folders(): Folder[]                               // PUBLIC first
saveFolder(folder: Folder): void
deleteFolder(id: string): boolean                 // never 'public'
moveDocument(id: string, folder: string): void
record(event: Activity): void                     // keeps the newest 5000
events(limit: number): Activity[]                 // newest first
```
`session()` returns null for an inactive user. `migrate(db: DatabaseSync, path: string): void` runs inside a transaction, sets `PRAGMA user_version = 1`, and writes `<path>.v0.bak` (`VACUUM INTO`) only when a version 0 database with a `users` table is found. `editor = 1` becomes `role = 'editor'`, else `'reader'`; documents get `folder = 'public'`.

- [ ] Tests in `test/store.test.ts`: build a v0 database with today's SCHEMA (one editor, one reader, one session, one document); open `SqliteStore`; assert roles `editor`/`reader`, document folder `public`, the session still resolves, `.v0.bak` exists. Open again: same data, backup mtime unchanged. For both stores: folder save/list/delete (`deleteFolder('public') === false`), members of a saved folder round-trip, deactivated user's session is null, `events` newest first.
- [ ] Run `npm test`, see the new tests fail; implement; `npm test && npm run typecheck` pass; commit.

### Task 2: Library with per-document indexing

**Files:** Modify `core/search.ts`, `server/app.ts`, `test/core.test.ts`; create `server/library.ts`.

**Produces:**
```ts
// core/search.ts
class Index { constructor(all?: Passage[]); add(doc: string, passages: Passage[]): void; remove(doc: string): void;
  search(question: string, o?: { docs?: Iterable<string>; limit?: number }): Hit[] }  // docs given and empty → []
// server/library.ts
interface Entry { doc: Doc; clauses: (Clause & { facts: Fact[] })[] }
class Library { constructor(docs: Doc[]); add(doc: Doc): Entry; remove(id: string): void; get(id: string): Entry | undefined; all(): Entry[]; index: Index }
```
`remove` must also lower the term document counts and total length.

- [ ] Tests: `add` then `remove` gives the same hits and scores as an index never holding that document; `search(q, { docs: [] })` is `[]`.
- [ ] Fail, implement, pass, commit.

### Task 3: Sign-in and own password

**Files:** Create `server/auth.ts`, `test/access.test.ts`; modify `server/app.ts`, `server/index.ts`, `server/config.ts`.

**Produces:** `Options.client?: (request: Request, env: unknown) => string`; `class Limiter { try(key: string, max: number, now: number): boolean; clear(key: string): void }` (window 5 minutes, counted before the slow check). Keys: `ip + name` max 5, `ip` max 30. `GET /api/me` → `{ name, role, editor: role !== 'reader', model }`. `POST /api/password { current, password }` (password 10–200) → 401 `login` if current is wrong, rate limited like sign-in, ends the user's other sessions. `TRUST_PROXY=1` takes the last `X-Forwarded-For` entry, else the socket address.

- [ ] Tests: 5 wrong tries from one address → 429 there, but 200 with the right password from another; inactive user → 401; password change → old second session 401, current one 200, new password signs in.
- [ ] Fail, implement, pass, commit.

### Task 4: Folder access on every document route

**Files:** Create `server/access.ts`; modify `server/app.ts`; extend `test/access.test.ts`.

**Produces:** `canSee(user: User, folder: Folder | undefined): boolean` (admin, or `everyone`, or member). Summary gains `folder`. `POST /api/documents` takes form field `folder` (default `public`); `PATCH /api/documents/:id { folder }` needs editor or admin who sees both folders. `GET /api/folders` → visible folders `{ id, name, everyone }`, plus `members` for admins. Hidden documents and folders answer exactly like missing ones (404 `gone`). Upload, delete and move are recorded.

- [ ] Tests (both stores): a restricted folder with one member; a non-member gets no trace of its document in list, get, file, delete, ask (with and without `docs`), facts, calendar, compare; a member and an admin do; a user who sees nothing gets `[]` hits.
- [ ] Fail, implement, pass, commit.

### Task 5: Admin API

**Files:** Create `server/admin.ts`; modify `server/app.ts`; extend `test/access.test.ts`.

**Produces** (admin only, 403 `admins` otherwise):
- `GET /api/users` → `{ id, name, role, active }[]` (never hashes); `POST /api/users { name, password, role }` → 201, 409 `exists`; `PATCH /api/users/:id { role?, active?, password? }` → 409 `self` when changing own role or active.
- `POST /api/folders { name, everyone, members }`, `PATCH /api/folders/:id` (same fields), `DELETE /api/folders/:id` → 409 `not_empty` with documents, 409 `public` for the public folder; duplicate name 409 `exists`.
- `GET /api/events` → newest 200.
- `Options.hashPassword?: (password: string) => Promise<string>`; without it (demo) creating users and changing passwords answers 403.

- [ ] Tests: each rule above, and each change appears in `/api/events`.
- [ ] Fail, implement, pass, commit.

### Task 6: Command line, docs, full verification

**Files:** Modify `server/user.ts`, `server/index.ts`, `README.md`, `README.fa.md`, `web/src/api.ts` (error texts for `admins`, `exists`, `self`, `not_empty`).

`npm run user -- add <name> [--editor|--admin]`; the server warns when no active admin exists. READMEs describe roles, folders, the upgrade backup and `TRUST_PROXY`; remove "All users of one server see all of its documents".

- [ ] `npm run typecheck && npm test && npm run build && npm run build:demo && npm run e2e && npm run e2e -- server` all pass; commit and push.

# Vellum Sprint Blueprint

This document is the **system map** for Vellum as deployed on this host. It focuses on **where things live**, **how requests flow**, and **which file to change** for common sprint tasks.

**Documentation policy:** All **product direction, roadmap, and system map** for this repository live in this file only. Do not add separate long-form plan documents under `docs/` (or elsewhere in the tree) without folding the content here. **Exception:** `README.md` (quick start), `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, and `SECURITY.md` stay as standard short repo pages—they are not duplicate roadmaps; link readers here for architecture and phased work.

## TL;DR

- **App root**: `/opt/vellum`
- **Web server**: Node.js + Express
- **Templates**: EJS (`/opt/vellum/views/**`)
- **Persistent data root**: `/var/lib/vellum` (override with `VELLUM_DATA_DIR` in `.env`)
- **Database**: SQLite via `better-sqlite3` at `$VELLUM_DATA_DIR/db/vellum.db`
- **File storage**: `$VELLUM_DATA_DIR/{uploads,covers,profiles}`
- **Backups (rotating, WAL-safe)**: `$VELLUM_DATA_DIR/backups` (daily via `vellum-backup.timer`)
- **Service**: systemd unit `/etc/systemd/system/vellum.service` runs `node app.js` in `/opt/vellum` (port **3000**)
- **Cross-instance / discovery + access requests**: phased roadmap under **Cross-instance linking (implementation plan)** below (not implemented until those phases are built).
- **Same-instance beta**: execution checklist under **Same-instance beta (execute first)** below—do this before any multi-host work.

## Runtime & deployment

### Service

- **Unit**: `/etc/systemd/system/vellum.service`
- **ExecStart**: `/usr/bin/node app.js`
- **WorkingDirectory**: `/opt/vellum`
- **Environment**: `NODE_ENV=production`

### Environment variables

- **Loaded by dotenv**: `/opt/vellum/.env` (because `app.js` calls `require('dotenv').config()`).
- Required:
  - `SESSION_SECRET` — sessions.
  - `VELLUM_DATA_DIR` — root for DB, uploads, covers, profiles, backups (defaults to `/var/lib/vellum` if unset).

## Filesystem layout & static bindings

All paths are derived from `VELLUM_DATA_DIR` via [`config/paths.js`](./config/paths.js) — never hard-code data paths in routes.

In `/opt/vellum/app.js`:

- `app.use(express.static('public'))` serves `/opt/vellum/public/**`.
- Static mappings (defaults shown):
  - `/uploads` → `/var/lib/vellum/uploads`
  - `/covers` → `/var/lib/vellum/covers`
  - `/profiles` → `/var/lib/vellum/profiles`

These mappings are important: the reader loads EPUBs as `ePub("/uploads/<filepath>")` and covers/avatars are served from `/covers` and `/profiles`.

## Entry points (code map)

- **Server boot**: `/opt/vellum/app.js`
  - view engine config, static mappings, session middleware, route wiring, port 3000 listener.
- **DB handle**: `/opt/vellum/db.js`
  - opens `$VELLUM_DATA_DIR/db/vellum.db` (via `config/paths.js`) and sets `journal_mode = WAL`.
- **Path config**: `/opt/vellum/config/paths.js` — single source of truth for data paths.
- **DOCX/EPUB conversion**: `/opt/vellum/pandoc_util.js`
  - uses `pandoc` via `child_process.exec` to:
    - DOCX → Markdown (extract-media under `$VELLUM_DATA_DIR/uploads/media`)
    - Markdown → EPUB3

## Backups

- **Script**: [`scripts/backup_db.sh`](./scripts/backup_db.sh) — WAL-safe SQLite `.backup` + `user-content.tgz` + schema fingerprint, prunes by `KEEP_DAYS` (default 14).
- **Schedule**: `/etc/systemd/system/vellum-backup.timer` (daily, randomized 15min delay).
- **Output**: dated dirs under `$VELLUM_DATA_DIR/backups/`.
- **Run manually**: `sudo /opt/vellum/scripts/backup_db.sh`.

## Pre-change checklist (before any schema-affecting edit)

1. `sqlite3 $VELLUM_DATA_DIR/db/vellum.db "PRAGMA wal_checkpoint(TRUNCATE);"`
2. `/opt/vellum/scripts/backup_db.sh` — produces a verified, dated snapshot.
3. Add a new dated, idempotent file under `migrations/` (use `ADD COLUMN` guarded by try/catch and `CREATE TABLE IF NOT EXISTS`).
4. Restart vellum, then smoke-test `/`, `/auth/login`, `/u/<owner>` → all 200.
5. If anything fails, restore the snapshot from step 2 instead of editing live.

## Route map (routes → views → storage → DB)

Mounted in `/opt/vellum/app.js`:

- `/` → `/opt/vellum/routes/index.js` (Public Library + author landing page)
- `/archive` → `/opt/vellum/routes/archive.js` (Member Archive; requires login)
- `/auth` → `/opt/vellum/routes/auth.js` (login/register/logout)
- `/author` → `/opt/vellum/routes/author.js` (dashboard + book upload/edit/publish + profile + recompile)
- `/settings` → `/opt/vellum/routes/settings.js` (account/profile update; see **Known mismatches**)
- `/read` → `/opt/vellum/routes/read.js` (reader + JSON comment endpoints)
- `/` → `/opt/vellum/routes/blog.js` (public blog pages + author post management endpoints)

### Public Library

- **Route**: `GET /` (`routes/index.js`)
- **View**: `views/index.ejs`
- **DB queries**:
  - `books` joined with `users`, filtered to `books.published = 1`
  - `posts` joined with `users`, filtered to `posts.published = 1`

### Member Archive (logged-in)

- **Route**: `GET /archive` (`routes/archive.js`)
- **View**: `views/archive.ejs`
- **DB**: selects all books (published + drafts) joined with users for author name.

### Auth

- **Routes**: `routes/auth.js`
  - `GET /auth/login` → `views/auth/login.ejs`
  - `POST /auth/login` → Passport local auth
  - `POST /auth/logout` → logout then redirect `/`
  - `GET /auth/register` → `views/auth/register.ejs`
  - `POST /auth/register` → invite-token gated registration
- **Invite tokens**
  - `/opt/vellum/scripts/generate_token.js` inserts a random token into `invite_tokens`.

### Author (books)

- **Routes**: `routes/author.js`
  - `GET /author` → `views/author/dashboard.ejs`
  - `GET /author/upload` → `views/author/upload.ejs`
  - `POST /author/upload` → stores file(s) under `$VELLUM_DATA_DIR/uploads` + inserts into `books`
    - EPUB: stored as-is
    - DOCX: converts to Markdown and compiles an EPUB; stores EPUB, optionally deletes DOCX
  - `POST /author/delete/:id` → deletes uploads + cover + book row + comments
  - `POST /author/toggle-publish/:id` → flips `books.published`
  - `GET /author/edit/:id` → `views/author/edit.ejs` (metadata + cover replacement)
  - `POST /author/edit/:id` → updates book title/description/cover
  - `GET /author/settings` → redirects to `/settings` (canonical settings)
  - `POST /author/settings` → redirects to `/settings/update` (canonical settings)
  - `POST /author/recompile/:id` → rebuilds EPUB from `books.content_md` (DOCX-imported books)
  - `GET /author/collections` → `views/author/collections.ejs` (series + anthologies list)
  - `GET/POST /author/collections/new` → create collection
  - `GET/POST /author/collections/edit/:id` → edit metadata + assign/reorder member books
  - `POST /author/collections/delete/:id` → delete collection (books become standalone)

Public collection page:
- `GET /u/:username/collections/:slug` → `views/portfolio/collection.ejs` (ordered parts)

### Reader + comments

- **Route**: `GET /read/:id` (`routes/read.js`)
- **View**: `views/reader/view.ejs`
- **Access control**:
  - if `book.published === 0` and user not logged in → redirect to `/auth/login`
  - if not logged in → forces “public mode” (hides sidebar + disables commenting)
- **Comment endpoints**:
  - `POST /read/:id/comment` (auth required) inserts into `comments` (sanitized)
  - `DELETE /read/:id/comment/:commentId` (auth required) deletes own comment

The reader is mostly implemented as **inline JS** inside `views/reader/view.ejs` (uses `epubjs`, `jszip`, DOM building with `textContent` for safety).

### Blog + posts

Public:
- `GET /u/:username/blog` → `views/portfolio/blog.ejs`
- `GET /u/:username/blog/:slug` → `views/portfolio/post.ejs`

Author management (auth required):
- `GET /author/posts` → `views/author/posts.ejs`
- `GET /author/posts/new` → `views/author/post_edit.ejs`
- `POST /author/posts/new` → inserts into `posts`
- `POST /author/posts/import` → DOCX → Markdown via `pandoc_util.js` then inserts into `posts`
- `GET /author/posts/edit/:id` + `POST /author/posts/edit/:id`
- `POST /author/posts/delete/:id`
- `POST /author/posts/toggle/:id`

## Data model (SQLite)

### Baseline schema (historical)

`/opt/vellum/migrations/legacy/init_db.js` creates `users`, `books` (with **legacy** `is_published`), `comments`, `sessions`, and `invite_tokens`.

### Patches / migrations (ad-hoc)

Schema changes have been applied via scripts:

- Legacy patch scripts are kept under `/opt/vellum/migrations/legacy/*` for provenance:
  - `patch_publish.js`, `patch_consolidate.js`, `patch_master.js`, `patch_profile.js`, `patch_quote.js`, `patch_portfolio.js`
- Cleanup migration (applied 2026-04-30):
  - `/opt/vellum/migrations/20260430_drop_unused_columns.js` dropped unused/duplicate DB columns so the live schema matches what the app actually uses.

### Canonical “as-used” schema (what the running code expects)

Treat these as the practical schema, since the app code queries them:

- `users`
  - `id`, `username`, `password_hash`, `role`, `bio`, `avatar_path`, `display_name`, `created_at`
- `books`
  - `id`, `author_id`, `title`, `description`, `filepath`, `cover_path`, `published`, `created_at`
  - DOCX pipeline fields: `content_md`, `source_type`, `last_compiled`
  - Work grouping: `work_type` (`novel` | `short_story`), `collection_id`, `position_in_collection`
- `book_collections`
  - `id`, `author_id`, `title`, `slug`, `kind` (`series` | `anthology`), `description`, `cover_path`, `created_at`
  - `UNIQUE(author_id, slug)` — series contain novels; anthologies contain short stories
- `posts`
  - `id`, `author_id`, `title`, `slug`, `content_md`, `published`, `created_at`, `updated_at`
- `comments`
  - `id`, `book_id`, `user_id`, `cfi_range`, `content`, `parent_id`, `quote`, `created_at`
- `invite_tokens`
  - `token`, `used`, `created_at`
- Sessions are stored in `$VELLUM_DATA_DIR/db/sessions.db` by `connect-sqlite3` (separate from `vellum.db`).

## Critical flows (diagrams)

### Auth/session request flow

```mermaid
flowchart TD
  Browser-->Express
  Express-->SessionMiddleware
  SessionMiddleware-->SQLiteSessionsDB
  Express-->PassportSession
  PassportSession-->RouteHandlers
  RouteHandlers-->SQLiteAppDB
```

### Book upload flow (EPUB and DOCX)

```mermaid
flowchart TD
  AuthorBrowser-->AuthorUploadRoute
  AuthorUploadRoute-->MulterUpload
  MulterUpload-->SSDUploads
  AuthorUploadRoute--"DOCX"-->PandocUtil
  PandocUtil--"pandoc"-->EPUBFile
  AuthorUploadRoute-->SQLiteAppDB
  ReaderRoute-->EPUBJs
  EPUBJs-->BrowserReader
```

### Reader + annotation flow

```mermaid
flowchart TD
  ReaderUI--"select text"-->Prompt
  Prompt--"POST /read/:id/comment"-->ReadRoute
  ReadRoute-->SanitizeHtml
  SanitizeHtml-->SQLiteAppDB
  SQLiteAppDB-->ReaderUI
```

## Where to change X (high-signal index)

- **Navigation / layout**
  - Navbar + top-level links: `/opt/vellum/views/partials/header.ejs`
  - Global styles: `/opt/vellum/public/css/style.css`
- **Public library shelves**
  - Query/grouping: `/opt/vellum/routes/index.js`
  - Shelf UI: `/opt/vellum/views/index.ejs`
- **Member archive listing**
  - Data: `/opt/vellum/routes/archive.js`
  - UI: `/opt/vellum/views/archive.ejs`
- **Author dashboard**
  - Data: `/opt/vellum/routes/author.js`
  - UI: `/opt/vellum/views/author/dashboard.ejs`
- **Upload + conversion constraints**
  - File type/size rules: `/opt/vellum/routes/author.js`
  - DOCX/EPUB conversion: `/opt/vellum/pandoc_util.js`
- **Reader UI + behavior**
  - Server access control + comment endpoints: `/opt/vellum/routes/read.js`
  - Reader client logic + DOM rendering: `/opt/vellum/views/reader/view.ejs`
- **Blog**
  - Public blog routes: `/opt/vellum/routes/blog.js`
  - Public blog views: `/opt/vellum/views/portfolio/blog.ejs`, `/opt/vellum/views/portfolio/post.ejs`
  - Author post management UI: `/opt/vellum/views/author/posts.ejs`, `/opt/vellum/views/author/post_edit.ejs`

## Known mismatches / risks (fix candidates for the sprint)

1) **Missing `views/error.ejs`**
✅ Fixed: `views/error.ejs` exists, so these error renders no longer crash due to a missing template.

2) **Two “settings” systems that don’t match**
✅ Fixed: settings are centralized on `/settings` (GET `/settings`, POST `/settings/update`). The legacy `/author/settings` route now redirects into the canonical endpoints.

3) **Schema drift / patch naming inconsistencies**
✅ Mitigated: the live DB schema was cleaned to remove the legacy/duplicate columns (e.g. `books.contentmd`, `books.sourcetype`, `books.lastcompiled`, etc.). Legacy patch scripts remain in `/opt/vellum/migrations/legacy` for history, but should not be rerun casually.

4) **Posts `updated_at` is referenced but not migrated**
✅ Fixed: the live DB includes `posts.updated_at` and post editing updates it successfully.

5) **Planned-but-unwired templates (intentional for this deployment)**
- `views/auth/invite.ejs` and `views/auth/terms.ejs` are not wired to `/auth/invite` or `/auth/terms` **by intent** for a single-operator instance; routes can be added later if onboarding requirements change.

## Instance roles and access (shipped)

**Same instance:** Any logged-in member (`admin` or `member`) has full access to all unpublished **books** on that deployment—Member Archive, reader, comments. No collaborator request flow.

**Cross-instance peers:** Only users with `role = admin` (or `SITE_OWNER_USERNAME`) may send/accept peer requests, use the remote reader, and receive inbound peer API calls. Peer book API serves **admin-authored** drafts only.

**Admin tools:** [`/admin/members`](/opt/vellum/routes/admin.js) — invite token generation, member list, delete member (cascades all content).

**Helpers:** [`lib/roles.js`](/opt/vellum/lib/roles.js), [`lib/access_control.js`](/opt/vellum/lib/access_control.js), [`lib/delete_member.js`](/opt/vellum/lib/delete_member.js).

## Cross-instance linking (implementation plan)

**Product direction:** Decentralized self-publishing: each deployment is sovereign. **Members** on an instance share drafts openly with each other. **Admins** on different instances may **peer** to share admin-authored unpublished work.

**Design principle:** Public sees published content only. Same-instance members see all instance drafts. Cross-instance access is admin-to-admin via signed peer APIs.

**Non-goal for early phases:** Mandatory ActivityPub / WebFinger / inbox-outbox for arbitrary strangers.

### Optional ActivityPub (deferred)

If you ever need interoperability with third-party fediverse software, the usual stack WebFinger, actor JSON with content negotiation, inbox/outbox, HTTP signatures, outbound delivery queue with retries, and moderation allowlists is a large lift—prefer **pairwise peer APIs (Phase 2)** unless standards-based federation is a hard requirement. Treat ActivityPub as a possible Phase 3 extension, not the default path.

### Resolved model (high level)

| Layer | What is exposed | Access rule |
|--------|-----------------|-------------|
| **Discovery** | Public profile stub: display name, username, optional `PUBLIC_BASE_URL`, avatar/bio as today, “exists on network” | Readable without trust |
| **Relationship** | Pending / accepted link between **local user** and **remote identity** (`remote_base_url` + remote username or opaque id) | Created via **request**; **approve** flips to active |
| **Private shares** | Draft books, unpublished posts, extended biography notes | Only after relationship **accepted** (and optional per-resource grants later) |
| **Comments across hosts** | Same sanitization as today; caller must prove identity acceptable to author’s server | Signed requests or shared-secret peer tokens (phase 2+) |

```mermaid
flowchart LR
  subgraph discovery [Discovery]
    Dir[Directory_or_search]
    Profile[Public_profile_metadata]
  end
  subgraph gate [Access_gate]
    Req[Request_access]
    Approve[Owner_approves]
    Grant[Relationship_active]
  end
  subgraph payload [Protected_payload]
    Drafts[Unpublished_books_posts]
    XComments[Cross_instance_comments]
  end
  Dir --> Profile
  Profile --> Req
  Req --> Approve
  Approve --> Grant
  Grant --> Drafts
  Grant --> XComments
```

### Phased implementation (recommended order)

**Phase 0 — Instance identity & config**

- Add env (document in `.env.example` when added): e.g. `PUBLIC_BASE_URL` (canonical URL of this deployment), optional `INSTANCE_DISPLAY_NAME`.
- Central helper (new small module under `/opt/vellum/lib/` or inline in `app.js` once): resolve “this instance’s public URL” for links in emails/UI later.
- Extend [`/opt/vellum/BLUEPRINT.md`](BLUEPRINT.md) / README when behavior ships (this section stays the roadmap).

**Phase 1 — Same-instance: discoverability + request workflow**

- **Directory / discovery UI:** List authors with public published work (reuse queries similar to [`routes/index.js`](/opt/vellum/routes/index.js)); optional search by display name / username.
- **Access requests (local peers):** User A requests access to User B’s non-public work (or a generic “collaborator request”). Store **`access_requests`** (or similarly named) table: `requester_id`, `target_user_id`, `status` (`pending` | `accepted` | `rejected`), `created_at`, `resolved_at`.
- **Inbox for B:** Route + view for pending requests; accept/reject updates row.
- **Enforcement:** Extend [`routes/read.js`](/opt/vellum/routes/read.js) (and post routes if needed): if book/post is unpublished, allow **author**, **requester with accepted relationship to author**, or legacy rules—deny others.

This phase validates UX and DB rules **before** any cross-host HTTP.

**Phase 2 — Cross-instance: identities + peer tokens**

- Represent remote party as `(remote_base_url, remote_username)` with optional cached display name; normalize URLs (origin only, HTTPS recommended).
- **Outbound:** From approved relationship, generate **scoped API tokens** or **HMAC-signed requests** (shared secret exchanged once at approve time and stored server-side only).
- **Inbound:** New route prefix e.g. `/api/federation/*` or `/api/peers/*`: verify signature or bearer token, map to local `user_id` relationship, then apply same read rules as Phase 1.
- **Minimum viable transport:** HTTPS JSON endpoints between known origins; rate-limit and allowlist **peer origins** per relationship.

**Phase 3 — Polish & optional standards**

- Notifications (email or on-site only).
- Revocation, expiry of tokens, audit log of grants.
- **Optional:** ActivityPub subset only if you need discovery/follow with third-party software—otherwise stay on pairwise APIs (see **Optional ActivityPub (deferred)** above).

### Data model additions (to implement in migrations)

Sketch only—exact columns decided at implementation time:

- **`access_requests`** (Phase 1): local request queue.
- **`peer_relationships`** or extended requests with `peer_origin`, `remote_user_ref`: ties local user to approved peer (local or remote row shape TBD).
- **Secrets:** Never store remote passwords; store **relationship tokens** or **signing keys** hashed like passwords.

### Where to implement (when coding)

| Concern | Likely files |
|---------|----------------|
| Mount new routes | [`/opt/vellum/app.js`](/opt/vellum/app.js) |
| Reader access rules | [`/opt/vellum/routes/read.js`](/opt/vellum/routes/read.js), [`/opt/vellum/views/reader/view.ejs`](/opt/vellum/views/reader/view.ejs) |
| Blog/post visibility | [`/opt/vellum/routes/blog.js`](/opt/vellum/routes/blog.js) |
| Settings / profile | [`/opt/vellum/routes/settings.js`](/opt/vellum/routes/settings.js), [`/opt/vellum/views/author/settings.ejs`](/opt/vellum/views/author/settings.ejs) |
| Nav / discovery entry | [`/opt/vellum/views/partials/header.ejs`](/opt/vellum/views/partials/header.ejs) |

### Security checklist (carry forward each phase)

- CSRF on all POST approve/reject flows (same as existing forms).
- Rate-limit request creation and peer API calls.
- Sanitize any new user-generated fields; unchanged comment pipeline for cross-instance once authenticated.
- Log peer origin on deny for abuse debugging.

## Same-instance beta (execute first)

**Rule:** Ship and validate **one deployment** with real testers before implementing **Cross-instance** Phase 2+ (peer HTTP, tokens, multiple origins).

### Checklist (ops + product)

1. **Production hygiene:** HTTPS in front of the app, strong `SESSION_SECRET` in [`.env`](/opt/vellum/.env) (see [`.env.example`](/opt/vellum/.env.example)), systemd / process manager as you already use.
2. **Backups:** Daily WAL-safe backups run via `vellum-backup.timer`. Snapshots live under `$VELLUM_DATA_DIR/backups/`.
3. **Invites:** Use [`scripts/generate_token.js`](/opt/vellum/scripts/generate_token.js) for tester accounts; confirm invite-only registration works end-to-end.
4. **Smoke pass (routes):** Public library `GET /`, member archive `GET /archive` (logged in), auth login/register/logout, author dashboard + upload + publish + reader `GET /read/:id`, blog `GET /u/:username/blog` and post page, `GET /settings` update.
5. **Optional before external beta:** Wire `GET`/`POST` [`/auth/terms`](/opt/vellum/views/auth/terms.ejs) and [`/auth/invite`](/opt/vellum/views/auth/invite.ejs) if you need policy/invite UX (templates exist; confirm routes in [`routes/auth.js`](/opt/vellum/routes/auth.js) when implementing).

### After same-instance beta is stable

- Implement **Cross-instance linking** phases in order: Phase 0–1 (same host, optional access requests) if needed, then Phase 2+ for multi-instance. Do not start Phase 2 until the checklist above is satisfied.


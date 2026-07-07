# Vellum

**Open source & self-hosted** publishing platform for authors — public profiles, blog, in-browser EPUB reader, invite-only collaborators, and admin-to-admin peer sharing for drafts.

[![Release](https://img.shields.io/github/v/release/PKS-Randy-Magnum/vellum?label=latest)](https://github.com/PKS-Randy-Magnum/vellum/releases/latest)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](./LICENSE)

**Latest stable:** [v0.1.1](https://github.com/PKS-Randy-Magnum/vellum/releases/latest) · **Bleeding edge:** clone `main` (may change daily).  
*v0.1.0 predates reader fixes — use v0.1.1 or newer.*

If you use or deploy Vellum, please credit [**PKS-Randy-Magnum**](https://github.com/PKS-Randy-Magnum) · [github.com/PKS-Randy-Magnum/vellum](https://github.com/PKS-Randy-Magnum/vellum). Licensed under [AGPL-3.0](./LICENSE) — see [NOTICE](./NOTICE).

| Start here | For |
|------------|-----|
| **[QUICKSTART.md](./QUICKSTART.md)** | Plain-language install, roles, invites, peers, going public |
| **[Releases](https://github.com/PKS-Randy-Magnum/vellum/releases/latest)** | Stable download (zip) or version to `git checkout` |
| **[BLUEPRINT.md](./BLUEPRINT.md)** | Routes, DB, deployment, roadmap (operators/developers) |

## Get started

**Requirements:** Linux (or similar), [Node.js](https://nodejs.org/) LTS, [Pandoc](https://pandoc.org/installing.html).

```bash
git clone https://github.com/PKS-Randy-Magnum/vellum.git
cd vellum
git checkout v0.1.1          # recommended — skip for latest main
npm ci
cp .env.example .env         # set SESSION_SECRET and SITE_OWNER_USERNAME
for f in migrations/2026*.js; do node "$f"; done
node app.js
```

Open `http://localhost:3000`. Full walkthrough: **[QUICKSTART.md](./QUICKSTART.md)**.

**No git?** On the [Releases](https://github.com/PKS-Randy-Magnum/vellum/releases/latest) page, download **Source code (zip)**, unzip, then run `npm ci` and the steps above from inside the folder.

## What it does

- Public author profiles that read like a personal site/CV
- Blog posts (Markdown stored, rendered safely)
- EPUB/DOCX book publishing with an in-browser reader

## Non-goals

- No “wall posts”, reposts, or social media feed mechanics
- No federation (ActivityPub) in this version

## Requirements

- Node.js (current LTS recommended)
- `pandoc` (required for DOCX import and Markdown → EPUB compilation)

## Quick start (local dev)

If you already cloned the repo (see **Get started** above):

```bash
npm ci
cp .env.example .env
node app.js
```

Visit `http://localhost:3000`.

When the server starts, it prints a short acknowledgement with the upstream
repository link. If you redistribute or deploy a modified copy, keep the
[NOTICE](./NOTICE) file with your distribution.

## Environment variables

See [`.env.example`](./.env.example). Key settings:

| Variable | Purpose |
|----------|---------|
| `SESSION_SECRET` | Required. Long random string for session cookies. |
| `VELLUM_DATA_DIR` | Where DB, uploads, and backups live (default `/var/lib/vellum`). |
| `SITE_OWNER_USERNAME` | Instance admin username (default `admin`). Manages invites, members, peers. |
| `PUBLIC_BASE_URL` | Public HTTPS URL of this deployment (required for cross-instance peers). |
| `INSTANCE_DISPLAY_NAME` | Optional label in peer UI. |

## Access model

| Audience | Unpublished books |
|----------|-------------------|
| Public | Hidden |
| Logged-in member (same instance) | Full read + comment |
| Cross-instance peer | Admin drafts only; **admins** operate peers |

- **Invites:** Admin generates tokens in **Members** (`/admin/members`) or via `node scripts/generate_token.js`.
- **Members:** Register at `/auth/register` with a one-time token; role is `member`.
- **Peers:** Admin-only; see [QUICKSTART.md](./QUICKSTART.md#cross-instance-peers-admins-only).

## Data storage

All persistent data lives under a single directory so a single backup captures
everything. The location is set in `.env` via `VELLUM_DATA_DIR` (default
`/var/lib/vellum`), and code reads it from [`config/paths.js`](./config/paths.js).

- DB: `$VELLUM_DATA_DIR/db/vellum.db`
- Sessions: `$VELLUM_DATA_DIR/db/sessions.db`
- Uploads: `$VELLUM_DATA_DIR/uploads`
- Covers: `$VELLUM_DATA_DIR/covers`
- Profiles: `$VELLUM_DATA_DIR/profiles`
- Rotating backups: `$VELLUM_DATA_DIR/backups`

## Backups

WAL-safe SQLite backups run via the `vellum-backup.timer` systemd timer (daily).

- Script: [`scripts/backup_db.sh`](./scripts/backup_db.sh)
- Run manually: `sudo /opt/vellum/scripts/backup_db.sh`
- Retention: `KEEP_DAYS` env var (default `14`)
- Each backup contains `vellum.db`, `sessions.db`, `user-content.tgz`, integrity
  reports, and a `SCHEMA_FINGERPRINT.txt` so restores can detect schema drift.

Because everything lives under `$VELLUM_DATA_DIR` on the container rootfs,
Proxmox container snapshots now capture code (`/opt/vellum`) and data
(`/var/lib/vellum`) in the same operation.

## Pre-change checklist (before any schema-affecting edit)

1. `sqlite3 $VELLUM_DATA_DIR/db/vellum.db "PRAGMA wal_checkpoint(TRUNCATE);"`
2. `/opt/vellum/scripts/backup_db.sh` (creates dated, verified snapshot)
3. Note in [`BLUEPRINT.md`](./BLUEPRINT.md) what is being changed
4. Make the change as an idempotent migration under `migrations/`
5. After restart: hit `/`, `/auth/login`, `/u/<owner>` and confirm 200s

## Operations

Invite-only registration uses one-time invite tokens stored in SQLite.

**Admin UI (recommended):** `/admin/members` → **Generate invite token**

**CLI fallback** (from your clone directory):

```bash
node scripts/generate_token.js
```

Run each idempotent migration script under `migrations/` **once**, in filename order, after pulling updates:

```bash
for f in migrations/2026*.js; do node "$f"; done
```

Or run individually from `20260430_drop_unused_columns.js` through `20260708_terms_tips_messages.js`.

## Support

Thanks for checking this out. Vellum is free and open source — no payment expected. If you enjoy my work and want to leave a tip, my [Venmo](https://venmo.com/ejs0118) is below. Totally optional; donations are appreciated but definitely not expected.

## License & attribution

Vellum is released under the [GNU Affero General Public License v3.0](./LICENSE).

You are welcome to fork, self-host, and build on it. We only ask that you:

- Keep the license and [NOTICE](./NOTICE) file with your copy
- Credit [**PKS-Randy-Magnum**](https://github.com/PKS-Randy-Magnum) and link back to this repository when you deploy, write about, or redistribute Vellum

Questions or contributions: open an issue or PR on GitHub.


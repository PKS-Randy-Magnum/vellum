# Vellum

**Open source & self-hosted.** Vellum is free to use, modify, and deploy on your
own server. If you run it (or a fork), please credit the original author:
[**PKS-Randy-Magnum**](https://github.com/PKS-Randy-Magnum) ·
[github.com/PKS-Randy-Magnum/vellum](https://github.com/PKS-Randy-Magnum/vellum)

Licensed under [AGPL-3.0](./LICENSE). See [NOTICE](./NOTICE) for attribution
guidance.

**New here?** See **[QUICKSTART.md](./QUICKSTART.md)** for a plain-language setup guide (roles, invites, peers, going public).

**System map and roadmap:** Everything operational—routes, DB layout, deployment, cross-instance phases—is documented only in [`BLUEPRINT.md`](./BLUEPRINT.md).

Vellum is a lightweight, publishing-forward web app for professional authors:

- Public author profiles that read like a personal site/CV
- Blog posts (Markdown stored, rendered safely)
- EPUB/DOCX book publishing with an in-browser reader

## Non-goals

- No “wall posts”, reposts, or social media feed mechanics
- No federation (ActivityPub) in this version

## Requirements

- Node.js (current LTS recommended)
- `pandoc` (required for DOCX import and Markdown → EPUB compilation)

## Quick start (development)

```bash
cd /opt/vellum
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

**CLI fallback:**
```bash
node /opt/vellum/scripts/generate_token.js
```

Run each idempotent migration script under `migrations/` **once**, in filename order, after pulling updates:

```bash
for f in /opt/vellum/migrations/2026*.js; do node "$f"; done
```

Or run individually from `20260430_drop_unused_columns.js` through `20260708_terms_tips_messages.js`.

## License & attribution

Vellum is released under the [GNU Affero General Public License v3.0](./LICENSE).

You are welcome to fork, self-host, and build on it. We only ask that you:

- Keep the license and [NOTICE](./NOTICE) file with your copy
- Credit [**PKS-Randy-Magnum**](https://github.com/PKS-Randy-Magnum) and link back to this repository when you deploy, write about, or redistribute Vellum

Questions or contributions: open an issue or PR on GitHub.


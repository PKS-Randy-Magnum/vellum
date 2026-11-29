# Vellum quick start

Plain-language guide for getting Vellum running and understanding who can do what.

For developers and operators, see [README.md](./README.md) and [BLUEPRINT.md](./BLUEPRINT.md).

## TL;DR

Vellum is a self-hosted site for authors: public profiles, a blog, and novels, short stories, and essays (EPUB/DOCX) with an in-browser reader.

1. Get a Linux server (or VM) with Node.js and [Pandoc](https://pandoc.org/installing.html).
2. Get the code — **pick one:**
   - **Stable (recommended):** [Latest release](https://github.com/PKS-Randy-Magnum/vellum/releases/latest) → download zip, or:
     ```bash
     git clone https://github.com/PKS-Randy-Magnum/vellum.git
     cd vellum
     git checkout v0.1.1
     ```
   - **Bleeding edge:** `git clone` and stay on `main`.
3. Install and configure:
   ```bash
   npm ci
   cp .env.example .env
   ```
4. Edit `.env`: set a long random `SESSION_SECRET` and your admin username in `SITE_OWNER_USERNAME`.
5. Run migrations after pulling updates (see README pre-change checklist).
6. Start the app: `node app.js` (or your systemd service).
7. Open `http://localhost:3000`, log in as admin, go to **Members** to generate invite tokens.

## Roles

| Role | Who | What they can do |
|------|-----|------------------|
| **Admin** | Instance owner (`SITE_OWNER_USERNAME`) | Everything members can do, plus: generate invites, delete members, cross-instance **peers** |
| **Member** | Anyone who registers with an invite token | Full access to **all drafts on this instance**; read, comment, upload. **No** cross-instance peers |

You own your instance. Members are guests on your server—they share everything with each other on that instance, but they cannot peer with other Vellum servers. To peer, they need to host their own instance as admin.

## Invites

Registration is invite-only.

**In the UI (recommended):** Log in as admin → **Members** (nav) or **Settings → Manage members & invites** → **Generate invite token**. Copy the token and send it to the person.

**On the server (optional):**
```bash
node /opt/vellum/scripts/generate_token.js
```

The new user goes to `/auth/register`, enters username, password, and the token.

## Same-instance access

If you are logged in on an instance, you can:

- See **all** unpublished books in **Member Archive** (`/archive`)
- Read and comment on any member's drafts
- View draft works on author profiles (when logged in)

**Public visitors** only see published work.

There is no request/approve step between members on the same server—access is open by design.

## Cross-instance peers (admins only)

Peers let **instance admins** on different servers share **unpublished** work with each other.

Requirements:

1. Each instance has a public **HTTPS** URL (not `localhost`).
2. Set in `.env`:
   ```
   PUBLIC_BASE_URL=https://your-vellum.example.com
   SITE_OWNER_USERNAME=youradminusername
   ```
3. Restart Vellum.

**Linking:** Admin → **Settings** → peer section → enter the other instance URL and their **admin** username → send request. The other admin accepts in **Inbox**.

**Reading peer drafts:** After the link is active, go to **Settings** → **Peer relationships** → **Browse drafts** on an outbound peer. That lists unpublished works by that instance’s admin (cover, title, author). Click **Read** to open them in your browser.

Manual fallback (same result): `/read/remote/<relId>/<bookId>` — `relId` is the outbound relationship id on your instance; `bookId` is the book id on the peer instance.

Peers only access **admin-authored unpublished** work on each instance—not member (“minion”) drafts. Published books on a peer are already public on their instance.

### Making your instance public

Vellum listens on port 3000. Put HTTPS in front of it with a reverse proxy:

- **[Caddy](https://caddyserver.com/docs/quick-starts/reverse-proxy)** — simplest; automatic TLS
- **[Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/)** — no router port forwarding
- **Nginx** + [Let's Encrypt](https://certbot.eff.org/) — traditional setup

Example Caddy block:
```caddy
vellum.example.com {
    reverse_proxy localhost:3000
}
```

## Member management

Admins can delete members from **Members** (`/admin/members`). Deletion removes the user and **all** their books, posts, projects, and uploaded files permanently.

You cannot delete yourself or other admins.

## Passwords

- **Change your password:** Settings → Change password (requires current password).
- **Admin reset:** Members → **Reset password** generates a one-time temporary password to share with the member.
- No email-based forgot-password flow yet.

## Terms

New users must accept **Terms & Conditions** at `/auth/terms` before registering. Existing users are prompted once on next login if they have not accepted yet.

## Works, essays, and the author page

**Upload New Work** accepts an EPUB or DOCX and a work type: novel, short story, or essay. Novels can join a series. Short stories can join an anthology. Essays stay standalone and never go into a collection.

The author dashboard can filter by Essays. Drafts show there and, while you are logged in, on the public profile with a Draft label. Public visitors only see published work.

A public profile lists sections in this order:

1. Projects
2. Published posts
3. Essays (only if the author has at least one)
4. Published books (collections, then standalone novels and short stories)
5. Resume (only if a PDF is uploaded)

The Public Library uses the same split: an Essays row, then Books. The author directory counts essays separately, and they are not included in the book total.

**Covers.** Upload a cover image if you have one. An essay with no cover shows the first page of the EPUB instead, scaled down on the profile card and on the library shelf. That preview skips a nav, table of contents, or title page when the file has one. A cover image always wins over the first-page preview.

**DOCX.** Word files are converted to EPUB. A leading title, byline, or Contents section is stripped so it is not repeated under Pandoc’s own table of contents. Recompile on the dashboard, or replace the file from Edit, runs that cleanup again. Replacing the file keeps the same work, publish state, and comments.

## Tip links

On **Edit book**, authors can add optional PayPal and Venmo URLs. They appear on **published** works only — in the public reader, on your profile book cards, and on collection pages. Voluntary tips only; no paywall inside Vellum.

## Messaging

- **Inbox** → **Messages**: any instance member can send plain-text messages to any other member.
- **Peer admins** can message linked peer admins on other instances (cross-server).
- Unread count shows on the Inbox nav link.

## Credit

Vellum is open source (AGPL-3.0). If you use or deploy it, please credit [PKS-Randy-Magnum](https://github.com/PKS-Randy-Magnum) and link to [the repository](https://github.com/PKS-Randy-Magnum/vellum).

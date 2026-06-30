// Seed a published Vellum showcase project for the admin user (idempotent).
const db = require('../db');

const CONTENT = `# Vellum

Vellum is a self-hosted portfolio and publishing platform I built to replace the noise of LinkedIn and algorithmic social feeds with something I own: a profile, a bookshelf, a blog, and a place to showcase code.

## What it does

- **Author profiles** at \`/u/:username\` — bio, links, resume, books, posts, and projects
- **DOCX → EPUB** pipeline via Pandoc for long-form writing
- **In-browser reader** with dark theme and paginated spreads (epub.js)
- **WAL-safe backups** of SQLite and user content under \`/var/lib/vellum\`

## Stack

| Layer | Choice |
|-------|--------|
| Runtime | Node.js + Express |
| Views | EJS |
| Database | SQLite (better-sqlite3) |
| Auth | Passport (local) |
| Documents | Pandoc |

## Architecture

All persistent data lives under a single directory (\`VELLUM_DATA_DIR\`, default \`/var/lib/vellum\`):

\`\`\`js
// config/paths.js
const DATA_DIR = process.env.VELLUM_DATA_DIR || '/var/lib/vellum';
module.exports = {
    DATA_DIR,
    DB_DIR: path.join(DATA_DIR, 'db'),
    UPLOADS_DIR: path.join(DATA_DIR, 'uploads'),
    // ...
};
\`\`\`

Daily backups use SQLite's online backup API so WAL-mode databases copy consistently:

\`\`\`bash
sqlite3 "$DB_DIR/vellum.db" ".backup '$OUT/vellum.db'"
\`\`\`

## Why I built it

Traditional publishing paths felt gated; social platforms felt like ad marketplaces. I wanted a quiet site where I control the layout, the writing, and the professional story—including this project write-up you're reading now.

## Status

Active development. This instance runs on my own infrastructure at [vellum.ejs-server.org](https://vellum.ejs-server.org).
`;

console.log('Vellum migration: seed vellum project for admin (2026-06-02)');

const admin = db.prepare('SELECT id FROM users WHERE username = ?').get('admin');
if (!admin) {
    console.log('skip seed (no admin user)');
    process.exit(0);
}

const existing = db.prepare(
    'SELECT id FROM projects WHERE author_id = ? AND slug = ?'
).get(admin.id, 'vellum');

if (existing) {
    console.log('skip seed (vellum project already exists)');
    process.exit(0);
}

const techTags = JSON.stringify([
    'Node.js', 'Express', 'SQLite', 'EJS', 'Pandoc', 'epub.js'
]);

db.prepare(`
    INSERT INTO projects (
        author_id, title, slug, summary, content_md,
        repo_url, demo_url, tech_tags, published
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
`).run(
    admin.id,
    'Vellum',
    'vellum',
    'Self-hosted portfolio and publishing platform — profiles, books, blogs, and project showcases without algorithmic feeds.',
    CONTENT,
    null,
    'https://vellum.ejs-server.org',
    techTags
);

console.log('OK   seeded published Vellum project for admin');
console.log('Done.');

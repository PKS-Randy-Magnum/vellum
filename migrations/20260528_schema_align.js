// Idempotent schema-alignment migration.
// Brings older DB instances up to what the running code (routes/*.js) expects.
// Safe to run multiple times: each step is wrapped and tolerates already-applied state.

const db = require('../db');

function tryExec(sql, label) {
    try {
        db.exec(sql);
        console.log(`OK   ${label}`);
    } catch (err) {
        console.log(`skip ${label} (${err.message})`);
    }
}

function hasColumn(table, col) {
    try {
        return db.pragma(`table_info(${table})`).some((c) => c.name === col);
    } catch {
        return false;
    }
}

function hasTable(name) {
    const row = db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name = ?"
    ).get(name);
    return !!row;
}

console.log('Vellum migration: schema-align (2026-05-28)');
console.log('SQLite version:', db.prepare('select sqlite_version() v').get().v);

// --- users: profile + display fields ---
tryExec('ALTER TABLE users ADD COLUMN display_name TEXT;',     'users.display_name');
tryExec('ALTER TABLE users ADD COLUMN avatar_path TEXT;',      'users.avatar_path');
tryExec('ALTER TABLE users ADD COLUMN photo_path TEXT;',       'users.photo_path');
tryExec('ALTER TABLE users ADD COLUMN headline TEXT;',         'users.headline');
tryExec('ALTER TABLE users ADD COLUMN website_url TEXT;',      'users.website_url');
tryExec('ALTER TABLE users ADD COLUMN links_json TEXT;',       'users.links_json');
tryExec('ALTER TABLE users ADD COLUMN location TEXT;',         'users.location');
tryExec('ALTER TABLE users ADD COLUMN cv_highlights_md TEXT;', 'users.cv_highlights_md');

// --- books: publish flag + docx pipeline columns ---
tryExec('ALTER TABLE books ADD COLUMN published INTEGER DEFAULT 0;', 'books.published');
tryExec('ALTER TABLE books ADD COLUMN content_md TEXT;',             'books.content_md');
tryExec('ALTER TABLE books ADD COLUMN source_type TEXT;',            'books.source_type');
tryExec('ALTER TABLE books ADD COLUMN last_compiled DATETIME;',      'books.last_compiled');

if (hasColumn('books', 'is_published') && hasColumn('books', 'published')) {
    try {
        const r = db.prepare(
            'UPDATE books SET published = is_published WHERE published = 0 AND is_published = 1'
        ).run();
        console.log(`OK   merged is_published -> published (${r.changes} rows)`);
    } catch (err) {
        console.log(`skip merge is_published (${err.message})`);
    }
}

// --- comments: threading + selected quote ---
tryExec('ALTER TABLE comments ADD COLUMN parent_id INTEGER DEFAULT NULL;', 'comments.parent_id');
tryExec('ALTER TABLE comments ADD COLUMN quote TEXT;',                     'comments.quote');

// --- posts: create with snake_case columns the routes expect ---
if (!hasTable('posts')) {
    db.exec(`
        CREATE TABLE posts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            author_id INTEGER,
            title TEXT,
            slug TEXT UNIQUE,
            content_md TEXT,
            published INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(author_id) REFERENCES users(id)
        );
    `);
    console.log('OK   created posts table');
} else {
    console.log('skip posts (already exists)');
    tryExec('ALTER TABLE posts ADD COLUMN updated_at DATETIME DEFAULT CURRENT_TIMESTAMP;', 'posts.updated_at');
}

console.log('Done.');

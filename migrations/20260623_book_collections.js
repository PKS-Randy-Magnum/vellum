// Idempotent migration: book work types and collections (series / anthology).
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

console.log('Vellum migration: book collections (2026-06-23)');
console.log('SQLite version:', db.prepare('select sqlite_version() v').get().v);

if (!hasTable('book_collections')) {
    db.exec(`
        CREATE TABLE book_collections (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            author_id INTEGER NOT NULL,
            title TEXT NOT NULL,
            slug TEXT NOT NULL,
            kind TEXT NOT NULL,
            description TEXT,
            cover_path TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(author_id) REFERENCES users(id),
            UNIQUE(author_id, slug)
        );
    `);
    console.log('OK   created book_collections table');
} else {
    console.log('skip book_collections table (exists)');
}

tryExec("ALTER TABLE books ADD COLUMN work_type TEXT DEFAULT 'novel';", 'books.work_type');
tryExec('ALTER TABLE books ADD COLUMN collection_id INTEGER;', 'books.collection_id');
tryExec('ALTER TABLE books ADD COLUMN position_in_collection INTEGER;', 'books.position_in_collection');

if (hasColumn('books', 'work_type')) {
    try {
        const r = db.prepare(
            "UPDATE books SET work_type = 'novel' WHERE work_type IS NULL OR work_type = ''"
        ).run();
        console.log(`OK   backfill books.work_type (${r.changes} rows)`);
    } catch (err) {
        console.log(`skip backfill work_type (${err.message})`);
    }
}

console.log('Done.');

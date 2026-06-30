// Create projects table for author portfolio showcases.
const db = require('../db');

function hasTable(name) {
    const row = db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name = ?"
    ).get(name);
    return !!row;
}

console.log('Vellum migration: add projects table (2026-06-02)');

if (!hasTable('projects')) {
    db.exec(`
        CREATE TABLE projects (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            author_id INTEGER NOT NULL,
            title TEXT NOT NULL,
            slug TEXT NOT NULL,
            summary TEXT,
            content_md TEXT,
            repo_url TEXT,
            demo_url TEXT,
            tech_tags TEXT,
            published INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(author_id) REFERENCES users(id),
            UNIQUE(author_id, slug)
        );
    `);
    console.log('OK   created projects table');
} else {
    console.log('skip projects (already exists)');
}

console.log('Done.');

// Idempotent: same-instance collaborator access requests.
const db = require('../db');

function hasTable(name) {
    const row = db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name = ?"
    ).get(name);
    return !!row;
}

console.log('Vellum migration: access_requests (2026-07-06)');

if (!hasTable('access_requests')) {
    db.exec(`
        CREATE TABLE access_requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            requester_id INTEGER NOT NULL,
            target_user_id INTEGER NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            message TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            resolved_at DATETIME,
            FOREIGN KEY(requester_id) REFERENCES users(id),
            FOREIGN KEY(target_user_id) REFERENCES users(id)
        );
        CREATE INDEX idx_access_requests_target ON access_requests(target_user_id, status);
        CREATE INDEX idx_access_requests_requester ON access_requests(requester_id, status);
    `);
    console.log('OK   created access_requests table');
} else {
    console.log('skip access_requests (exists)');
}

console.log('Done.');

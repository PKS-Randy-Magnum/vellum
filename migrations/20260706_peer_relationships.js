// Idempotent: cross-instance peer relationships and shared secrets.
const db = require('../db');

function hasTable(name) {
    const row = db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name = ?"
    ).get(name);
    return !!row;
}

console.log('Vellum migration: peer_relationships (2026-07-06)');

if (!hasTable('peer_relationships')) {
    db.exec(`
        CREATE TABLE peer_relationships (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            local_user_id INTEGER NOT NULL,
            peer_origin TEXT NOT NULL,
            remote_username TEXT NOT NULL,
            remote_display_name TEXT,
            direction TEXT NOT NULL DEFAULT 'inbound',
            status TEXT NOT NULL DEFAULT 'pending',
            secret_hash TEXT,
            request_message TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            activated_at DATETIME,
            revoked_at DATETIME,
            FOREIGN KEY(local_user_id) REFERENCES users(id),
            UNIQUE(local_user_id, peer_origin, remote_username, direction)
        );
        CREATE INDEX idx_peer_rel_local ON peer_relationships(local_user_id, status);
        CREATE INDEX idx_peer_rel_origin ON peer_relationships(peer_origin, remote_username, status);
    `);
    console.log('OK   created peer_relationships table');
} else {
    console.log('skip peer_relationships (exists)');
}

console.log('Done.');

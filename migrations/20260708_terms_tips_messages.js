// Idempotent: terms acceptance, per-book tip URLs, messaging tables.
const db = require('../db');

function tryExec(sql, label) {
    try {
        db.exec(sql);
        console.log('OK  ', label);
    } catch (err) {
        if (/duplicate column name/i.test(err.message)) {
            console.log('skip', label, '(exists)');
        } else {
            throw err;
        }
    }
}

console.log('Vellum migration: terms, tips, messaging (2026-07-08)');

tryExec('ALTER TABLE users ADD COLUMN terms_accepted_at DATETIME;', 'users.terms_accepted_at');
tryExec('ALTER TABLE books ADD COLUMN tip_paypal_url TEXT;', 'books.tip_paypal_url');
tryExec('ALTER TABLE books ADD COLUMN tip_venmo_url TEXT;', 'books.tip_venmo_url');

db.exec(`
    CREATE TABLE IF NOT EXISTS instance_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sender_id INTEGER NOT NULL,
        recipient_id INTEGER NOT NULL,
        body TEXT NOT NULL,
        read_at DATETIME,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(sender_id) REFERENCES users(id),
        FOREIGN KEY(recipient_id) REFERENCES users(id)
    );
`);
console.log('OK   instance_messages');

db.exec(`
    CREATE TABLE IF NOT EXISTS peer_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        local_user_id INTEGER NOT NULL,
        remote_origin TEXT NOT NULL,
        remote_username TEXT NOT NULL,
        body TEXT NOT NULL,
        read_at DATETIME,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(local_user_id) REFERENCES users(id)
    );
`);
console.log('OK   peer_messages');

db.exec(`
    CREATE TABLE IF NOT EXISTS peer_messages_sent (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        local_user_id INTEGER NOT NULL,
        remote_origin TEXT NOT NULL,
        remote_username TEXT NOT NULL,
        body TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(local_user_id) REFERENCES users(id)
    );
`);
console.log('OK   peer_messages_sent');

tryExec('CREATE INDEX IF NOT EXISTS idx_instance_messages_recipient ON instance_messages(recipient_id, read_at);', 'idx_instance_messages_recipient');
tryExec('CREATE INDEX IF NOT EXISTS idx_peer_messages_local ON peer_messages(local_user_id, read_at);', 'idx_peer_messages_local');

console.log('Done.');

// Add resume_path column for uploaded resume PDFs.
const db = require('../db');

function tryExec(sql, label) {
    try {
        db.exec(sql);
        console.log(`OK   ${label}`);
    } catch (err) {
        console.log(`skip ${label} (${err.message})`);
    }
}

console.log('Vellum migration: add users.resume_path (2026-05-28)');
tryExec('ALTER TABLE users ADD COLUMN resume_path TEXT;', 'users.resume_path');
console.log('Done.');

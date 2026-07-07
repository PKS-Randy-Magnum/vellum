// Idempotent: remove unused same-instance collaborator request table.
const db = require('../db');

console.log('Vellum migration: drop access_requests (2026-07-07)');

db.exec('DROP TABLE IF EXISTS access_requests;');
console.log('OK   dropped access_requests (if existed)');
console.log('Done.');

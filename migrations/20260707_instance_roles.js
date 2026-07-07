// Idempotent: normalize admin/member roles and revoke peer links for non-admins.
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const db = require('../db');

function getInstanceOwnerUsername() {
    const raw = process.env.SITE_OWNER_USERNAME || '';
    const trimmed = raw.trim();
    return trimmed || 'admin';
}

console.log('Vellum migration: instance_roles (2026-07-07)');

const owner = getInstanceOwnerUsername();

const adminResult = db.prepare(`
    UPDATE users SET role = 'admin' WHERE username = ?
`).run(owner);
console.log(`OK   set role=admin for username "${owner}" (${adminResult.changes} row(s))`);

const memberResult = db.prepare(`
    UPDATE users SET role = 'member'
    WHERE username != ? AND (role IS NULL OR role = '' OR role = 'author')
`).run(owner);
console.log(`OK   normalized member roles (${memberResult.changes} row(s))`);

if (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='peer_relationships'").get()) {
    const revoke = db.prepare(`
        UPDATE peer_relationships
        SET status = 'revoked', revoked_at = CURRENT_TIMESTAMP
        WHERE local_user_id NOT IN (SELECT id FROM users WHERE role = 'admin')
          AND status IN ('pending', 'active')
    `).run();
    console.log(`OK   revoked non-admin peer relationships (${revoke.changes} row(s))`);
}

console.log('Done.');

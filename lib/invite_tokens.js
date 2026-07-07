'use strict';

const crypto = require('crypto');
const db = require('../db');

function generateInviteToken() {
    const token = crypto.randomBytes(8).toString('hex');
    db.prepare('INSERT INTO invite_tokens (token) VALUES (?)').run(token);
    return token;
}

function listUnusedInviteTokens(limit = 20) {
    return db.prepare(`
        SELECT token, created_at
        FROM invite_tokens
        WHERE used = 0
        ORDER BY created_at DESC
        LIMIT ?
    `).all(limit);
}

function revokeInviteToken(token) {
    if (typeof token !== 'string' || !token.trim()) {
        return { ok: false, error: 'Invalid token' };
    }
    const info = db.prepare('DELETE FROM invite_tokens WHERE token = ? AND used = 0').run(token.trim());
    if (info.changes === 0) {
        return { ok: false, error: 'Token not found or already used' };
    }
    return { ok: true };
}

module.exports = {
    generateInviteToken,
    listUnusedInviteTokens,
    revokeInviteToken,
};

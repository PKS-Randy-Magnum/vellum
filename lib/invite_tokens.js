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

module.exports = {
    generateInviteToken,
    listUnusedInviteTokens,
};

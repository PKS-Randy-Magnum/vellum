'use strict';

const db = require('../db');

function getInstanceOwnerUsername() {
    const raw = process.env.SITE_OWNER_USERNAME || '';
    const trimmed = raw.trim();
    return trimmed || 'admin';
}

/**
 * Instance admin: owns peers, invites, and member management.
 * Matches role column or SITE_OWNER_USERNAME (session may be stale until re-login).
 */
function isAdmin(user) {
    if (!user || !user.username) return false;
    if (user.role === 'admin') return true;
    return user.username === getInstanceOwnerUsername();
}

function isAdminUserId(userId) {
    if (!userId) return false;
    const row = db.prepare('SELECT username, role FROM users WHERE id = ?').get(userId);
    return row ? isAdmin(row) : false;
}

function ensureAdmin(req, res, next) {
    if (!req.isAuthenticated()) {
        return res.redirect('/auth/login');
    }
    if (!isAdmin(req.user)) {
        if (req.accepts('html')) {
            return res.redirect('/settings?error=Admin+only');
        }
        return res.status(403).json({ error: 'Admin only' });
    }
    return next();
}

module.exports = {
    getInstanceOwnerUsername,
    isAdmin,
    isAdminUserId,
    ensureAdmin,
};

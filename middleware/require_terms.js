'use strict';

const db = require('../db');

function isExemptPath(req) {
    const p = req.path || '';
    if (p === '/auth/terms') return true;
    if (p === '/auth/login' || p === '/auth/register') return true;
    if (p.startsWith('/api/peers')) return true;
    if (p.startsWith('/uploads/')) return true;
    if (/^\/read\/\d+\/epub$/.test(p)) return true;
    return false;
}

function requireTermsAccepted(req, res, next) {
    if (!req.isAuthenticated()) return next();
    if (isExemptPath(req)) return next();

    const row = db.prepare('SELECT terms_accepted_at FROM users WHERE id = ?').get(req.user.id);
    if (row && row.terms_accepted_at) return next();

    const returnTo = encodeURIComponent(req.originalUrl || '/');
    return res.redirect(`/auth/terms?returnTo=${returnTo}`);
}

module.exports = { requireTermsAccepted };

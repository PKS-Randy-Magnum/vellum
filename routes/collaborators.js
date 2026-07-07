const express = require('express');
const db = require('../db');
const router = express.Router();
const { verifyCsrf } = require('../middleware/security');
const { isAdmin } = require('../lib/roles');

function ensureAuthenticated(req, res, next) {
    if (req.isAuthenticated()) return next();
    res.redirect('/auth/login');
}

router.get('/inbox', ensureAuthenticated, (req, res) => {
    const userIsAdmin = isAdmin(req.user);
    const peerIncoming = userIsAdmin ? db.prepare(`
        SELECT * FROM peer_relationships
        WHERE local_user_id = ? AND direction = 'inbound' AND status = 'pending'
        ORDER BY created_at DESC
    `).all(req.user.id) : [];

    res.render('collaborators/inbox', {
        title: 'Collaborator Inbox',
        isAdmin: userIsAdmin,
        peerIncoming,
        message: req.query.msg || null,
        error: req.query.error || null
    });
});

module.exports = router;

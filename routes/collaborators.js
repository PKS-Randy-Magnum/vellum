const express = require('express');
const db = require('../db');
const router = express.Router();
const { verifyCsrf } = require('../middleware/security');
const { getCollaboratorStatus } = require('../lib/access_control');

function ensureAuthenticated(req, res, next) {
    if (req.isAuthenticated()) return next();
    res.redirect('/auth/login');
}

router.get('/inbox', ensureAuthenticated, (req, res) => {
    const incoming = db.prepare(`
        SELECT ar.*, u.username AS requester_name, u.display_name AS requester_display
        FROM access_requests ar
        JOIN users u ON u.id = ar.requester_id
        WHERE ar.target_user_id = ? AND ar.status = 'pending'
        ORDER BY ar.created_at DESC
    `).all(req.user.id);

    const peerIncoming = db.prepare(`
        SELECT * FROM peer_relationships
        WHERE local_user_id = ? AND direction = 'inbound' AND status = 'pending'
        ORDER BY created_at DESC
    `).all(req.user.id);

    res.render('collaborators/inbox', {
        title: 'Collaborator Inbox',
        incoming,
        peerIncoming,
        message: req.query.msg || null,
        error: req.query.error || null
    });
});

router.post('/request/:username', ensureAuthenticated, verifyCsrf, (req, res) => {
    const target = db.prepare('SELECT id, username FROM users WHERE username = ?').get(req.params.username);
    if (!target) {
        return res.redirect('/authors?error=User+not+found');
    }
    if (target.id === req.user.id) {
        return res.redirect(`/u/${req.user.username}?error=Cannot+request+access+to+yourself`);
    }

    const existing = db.prepare(`
        SELECT id, status FROM access_requests
        WHERE requester_id = ? AND target_user_id = ?
        ORDER BY created_at DESC LIMIT 1
    `).get(req.user.id, target.id);

    if (existing && existing.status === 'pending') {
        return res.redirect(`/u/${target.username}?msg=Request+already+pending`);
    }
    if (existing && existing.status === 'accepted') {
        return res.redirect(`/u/${target.username}?msg=You+already+have+access`);
    }

    const message = typeof req.body.message === 'string' ? req.body.message.trim().slice(0, 500) : '';

    db.prepare(`
        INSERT INTO access_requests (requester_id, target_user_id, status, message)
        VALUES (?, ?, 'pending', ?)
    `).run(req.user.id, target.id, message || null);

    res.redirect(`/u/${target.username}?msg=Collaborator+request+sent`);
});

router.post('/accept/:id', ensureAuthenticated, verifyCsrf, (req, res) => {
    const row = db.prepare(`
        SELECT * FROM access_requests
        WHERE id = ? AND target_user_id = ? AND status = 'pending'
    `).get(req.params.id, req.user.id);

    if (!row) {
        return res.redirect('/collaborators/inbox?error=Request+not+found');
    }

    db.prepare(`
        UPDATE access_requests
        SET status = 'accepted', resolved_at = CURRENT_TIMESTAMP
        WHERE id = ?
    `).run(row.id);

    res.redirect('/collaborators/inbox?msg=Request+accepted');
});

router.post('/reject/:id', ensureAuthenticated, verifyCsrf, (req, res) => {
    const row = db.prepare(`
        SELECT * FROM access_requests
        WHERE id = ? AND target_user_id = ? AND status = 'pending'
    `).get(req.params.id, req.user.id);

    if (!row) {
        return res.redirect('/collaborators/inbox?error=Request+not+found');
    }

    db.prepare(`
        UPDATE access_requests
        SET status = 'rejected', resolved_at = CURRENT_TIMESTAMP
        WHERE id = ?
    `).run(row.id);

    res.redirect('/collaborators/inbox?msg=Request+rejected');
});

module.exports = router;

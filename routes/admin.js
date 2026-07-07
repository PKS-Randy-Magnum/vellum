const express = require('express');
const db = require('../db');
const router = express.Router();
const { verifyCsrf } = require('../middleware/security');
const { ensureAdmin } = require('../lib/roles');
const { generateInviteToken, listUnusedInviteTokens } = require('../lib/invite_tokens');
const { deleteMember } = require('../lib/delete_member');

function ensureAuthenticated(req, res, next) {
    if (req.isAuthenticated()) return next();
    res.redirect('/auth/login');
}

router.get('/members', ensureAuthenticated, ensureAdmin, (req, res) => {
    const members = db.prepare(`
        SELECT u.id, u.username, u.role, u.created_at,
               (SELECT COUNT(*) FROM books b WHERE b.author_id = u.id) AS book_count
        FROM users u
        ORDER BY u.created_at ASC
    `).all();

    res.render('admin/members', {
        title: 'Members',
        members,
        inviteTokens: listUnusedInviteTokens(),
        newToken: req.query.token || null,
        message: req.query.msg || null,
        error: req.query.error || null,
    });
});

router.post('/invites/generate', ensureAuthenticated, ensureAdmin, verifyCsrf, (req, res) => {
    try {
        const token = generateInviteToken();
        res.redirect(`/admin/members?token=${encodeURIComponent(token)}&msg=Invite+token+generated`);
    } catch (err) {
        console.error(err);
        res.redirect('/admin/members?error=Could+not+generate+token');
    }
});

router.post('/members/:id/delete', ensureAuthenticated, ensureAdmin, verifyCsrf, (req, res) => {
    const result = deleteMember(req.params.id, req.user);
    if (!result.ok) {
        return res.redirect(`/admin/members?error=${encodeURIComponent(result.error)}`);
    }
    res.redirect('/admin/members?msg=Member+deleted');
});

module.exports = router;

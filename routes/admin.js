const express = require('express');
const db = require('../db');
const router = express.Router();
const { verifyCsrf } = require('../middleware/security');
const { ensureAdmin, isAdmin } = require('../lib/roles');
const { generateInviteToken, listUnusedInviteTokens, revokeInviteToken } = require('../lib/invite_tokens');
const { deleteMember } = require('../lib/delete_member');
const { generateTemporaryPassword, setUserPassword } = require('../lib/passwords');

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
        tempPasswordUser: req.query.temp_user || null,
        tempPassword: req.query.temp_password || null,
        message: req.query.msg ? String(req.query.msg).replace(/\+/g, ' ') : null,
        error: req.query.error ? String(req.query.error).replace(/\+/g, ' ') : null,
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

router.post('/invites/:token/delete', ensureAuthenticated, ensureAdmin, verifyCsrf, (req, res) => {
    const result = revokeInviteToken(req.params.token);
    if (!result.ok) {
        return res.redirect(`/admin/members?error=${encodeURIComponent(result.error)}`);
    }
    res.redirect('/admin/members?msg=Invite+token+revoked');
});

router.post('/members/:id/reset-password', ensureAuthenticated, ensureAdmin, verifyCsrf, (req, res) => {
    const targetId = Number(req.params.id);
    if (!Number.isFinite(targetId)) {
        return res.redirect('/admin/members?error=Invalid+user');
    }
    if (targetId === req.user.id) {
        return res.redirect('/admin/members?error=Cannot+reset+your+own+password+here');
    }

    const target = db.prepare('SELECT id, username, role FROM users WHERE id = ?').get(targetId);
    if (!target) {
        return res.redirect('/admin/members?error=User+not+found');
    }
    if (isAdmin(target)) {
        return res.redirect('/admin/members?error=Cannot+reset+an+admin+password');
    }

    const tempPassword = generateTemporaryPassword();
    const result = setUserPassword(targetId, tempPassword);
    if (!result.ok) {
        return res.redirect(`/admin/members?error=${encodeURIComponent(result.error)}`);
    }

    res.redirect(
        `/admin/members?temp_user=${encodeURIComponent(target.username)}&temp_password=${encodeURIComponent(tempPassword)}&msg=Temporary+password+generated`
    );
});

router.post('/members/:id/delete', ensureAuthenticated, ensureAdmin, verifyCsrf, (req, res) => {
    const result = deleteMember(req.params.id, req.user);
    if (!result.ok) {
        return res.redirect(`/admin/members?error=${encodeURIComponent(result.error)}`);
    }
    res.redirect('/admin/members?msg=Member+deleted');
});

module.exports = router;

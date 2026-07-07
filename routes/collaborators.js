const express = require('express');
const db = require('../db');
const router = express.Router();
const { verifyCsrf, createRateLimiter } = require('../middleware/security');
const { isAdmin } = require('../lib/roles');
const {
    listConversations,
    listInstanceUsers,
    listActivePeerTargets,
    getInstanceThread,
    markInstanceThreadRead,
    getPeerThread,
    markPeerThreadRead,
    sendInstanceMessage,
    sendPeerMessage,
} = require('../lib/messages');

const messageLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 30,
    keyFn: (req) => (req.user ? `msg:${req.user.id}` : req.ip),
});

function ensureAuthenticated(req, res, next) {
    if (req.isAuthenticated()) return next();
    res.redirect('/auth/login');
}

router.get('/inbox', ensureAuthenticated, (req, res) => {
    const userIsAdmin = isAdmin(req.user);
    const tab = req.query.tab === 'peers' ? 'peers' : 'messages';
    const peerIncoming = userIsAdmin ? db.prepare(`
        SELECT * FROM peer_relationships
        WHERE local_user_id = ? AND direction = 'inbound' AND status = 'pending'
        ORDER BY created_at DESC
    `).all(req.user.id) : [];

    res.render('collaborators/inbox', {
        title: 'Inbox',
        isAdmin: userIsAdmin,
        tab,
        peerIncoming,
        conversations: listConversations(req.user.id, userIsAdmin),
        instanceUsers: listInstanceUsers(req.user.id),
        peerTargets: userIsAdmin ? listActivePeerTargets(req.user.id) : [],
        message: req.query.msg || null,
        error: req.query.error || null,
    });
});

router.get('/messages/:userId', ensureAuthenticated, (req, res) => {
    const otherId = parseInt(req.params.userId, 10);
    const other = db.prepare('SELECT id, username, display_name FROM users WHERE id = ?').get(otherId);
    if (!other || other.id === req.user.id) {
        return res.redirect('/collaborators/inbox?tab=messages&error=User+not+found');
    }

    markInstanceThreadRead(req.user.id, other.id);
    const thread = getInstanceThread(req.user.id, other.id);

    res.render('collaborators/messages', {
        title: `Messages — ${other.display_name || other.username}`,
        kind: 'instance',
        other,
        thread,
        peerRel: null,
        message: req.query.msg || null,
        error: req.query.error || null,
    });
});

router.get('/messages/peer/:relId', ensureAuthenticated, (req, res) => {
    if (!isAdmin(req.user)) {
        return res.redirect('/collaborators/inbox?error=Admin+only');
    }

    const rel = db.prepare(`
        SELECT * FROM peer_relationships
        WHERE id = ? AND local_user_id = ? AND status = 'active'
    `).get(req.params.relId, req.user.id);

    if (!rel) {
        return res.redirect('/collaborators/inbox?tab=messages&error=Peer+not+found');
    }

    markPeerThreadRead(req.user.id, rel.peer_origin, rel.remote_username);
    const thread = getPeerThread(req.user.id, rel.peer_origin, rel.remote_username);

    res.render('collaborators/messages', {
        title: `Messages — ${rel.remote_username}`,
        kind: 'peer',
        other: null,
        thread,
        peerRel: rel,
        message: req.query.msg || null,
        error: req.query.error || null,
    });
});

router.post('/messages/send', ensureAuthenticated, messageLimiter, verifyCsrf, async (req, res) => {
    const body = req.body.body || '';
    const returnTo = typeof req.body.returnTo === 'string' && req.body.returnTo.startsWith('/')
        ? req.body.returnTo
        : '/collaborators/inbox?tab=messages';

    try {
        if (req.body.target_kind === 'peer') {
            if (!isAdmin(req.user)) {
                return res.redirect(`${returnTo}?error=Admin+only`);
            }
            const relId = parseInt(req.body.peer_rel_id, 10);
            const result = await sendPeerMessage(req.user, relId, body);
            if (!result.ok) {
                return res.redirect(`${returnTo}?error=${encodeURIComponent(result.error)}`);
            }
            return res.redirect(returnTo);
        }

        const recipientId = parseInt(req.body.recipient_id, 10);
        const result = sendInstanceMessage(req.user.id, recipientId, body);
        if (!result.ok) {
            return res.redirect(`${returnTo}?error=${encodeURIComponent(result.error)}`);
        }
        return res.redirect(returnTo);
    } catch (err) {
        console.error(err);
        return res.redirect(`${returnTo}?error=Send+failed`);
    }
});

module.exports = router;

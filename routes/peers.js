const express = require('express');
const db = require('../db');
const path = require('path');
const fs = require('fs');
const router = express.Router();
const { verifyCsrf, createRateLimiter } = require('../middleware/security');
const { verifyPeerRequest, verifyInboundApi, verifyInboundPeer, generateSecret } = require('../lib/peer_auth');
const { sendPeerRequest, notifyPeerActivated } = require('../lib/peer_client');
const { getPublicBaseUrl, normalizePeerOrigin } = require('../lib/instance');
const { UPLOADS_DIR } = require('../config/paths');
const { isAdmin, isAdminUserId } = require('../lib/roles');
const { receivePeerMessage } = require('../lib/messages');

const peerApiLimiter = createRateLimiter({ windowMs: 60_000, max: 60 });

function ensureAuthenticated(req, res, next) {
    if (req.isAuthenticated()) return next();
    res.redirect('/auth/login');
}

function adminDenied(req, res) {
    if (req.accepts('html')) {
        return res.redirect('/settings?error=Admin+only');
    }
    return res.status(403).json({ error: 'Admin only' });
}

router.use('/api/peers', peerApiLimiter);

/** Inbound collaboration request from another Vellum instance. */
router.post('/api/peers/request', express.json(), async (req, res) => {
    try {
        const {
            target_username: targetUsername,
            requester_origin: requesterOrigin,
            requester_username: requesterUsername,
            requester_display_name: requesterDisplayName,
            message
        } = req.body || {};

        const origin = normalizePeerOrigin(requesterOrigin);
        if (!origin || !targetUsername || !requesterUsername) {
            return res.status(400).json({ error: 'target_username, requester_origin, requester_username required' });
        }

        const target = db.prepare('SELECT id, username, role FROM users WHERE username = ?').get(targetUsername);
        if (!target) {
            return res.status(404).json({ error: 'Target user not found on this instance' });
        }

        if (!isAdmin(target)) {
            return res.status(403).json({ error: 'Peer requests may only target instance admins' });
        }

        const existing = db.prepare(`
            SELECT id, status FROM peer_relationships
            WHERE local_user_id = ? AND peer_origin = ? AND remote_username = ?
              AND direction = 'inbound'
            ORDER BY created_at DESC LIMIT 1
        `).get(target.id, origin, requesterUsername);

        if (existing && existing.status === 'pending') {
            return res.json({ ok: true, status: 'pending', id: existing.id });
        }
        if (existing && existing.status === 'active') {
            return res.json({ ok: true, status: 'active', id: existing.id });
        }

        const info = db.prepare(`
            INSERT INTO peer_relationships (
                local_user_id, peer_origin, remote_username, remote_display_name,
                direction, status, request_message
            ) VALUES (?, ?, ?, ?, 'inbound', 'pending', ?)
        `).run(
            target.id,
            origin,
            requesterUsername,
            requesterDisplayName || requesterUsername,
            typeof message === 'string' ? message.slice(0, 500) : null
        );

        res.json({ ok: true, status: 'pending', id: info.lastInsertRowid });
    } catch (err) {
        console.error('peer request error:', err);
        res.status(500).json({ error: 'Internal error' });
    }
});

/** Remote instance confirms relationship with shared secret after local approve. */
router.post('/api/peers/activate', express.json(), (req, res) => {
    try {
        const {
            peer_origin: peerOrigin,
            peer_username: peerUsername,
            remote_username: remoteUsername,
            secret
        } = req.body || {};

        const origin = normalizePeerOrigin(peerOrigin);
        if (!origin || !peerUsername || !remoteUsername || !secret) {
            return res.status(400).json({ error: 'Missing activation fields' });
        }

        if (!verifyPeerRequest(req, secret)) {
            return res.status(403).json({ error: 'Invalid peer signature' });
        }

        const localUser = db.prepare('SELECT id, username, role FROM users WHERE username = ?').get(remoteUsername);
        if (!localUser) {
            return res.status(404).json({ error: 'Local user not found' });
        }

        if (!isAdmin(localUser)) {
            return res.status(403).json({ error: 'Peer activation requires an instance admin' });
        }

        const existing = db.prepare(`
            SELECT id FROM peer_relationships
            WHERE local_user_id = ? AND peer_origin = ? AND remote_username = ?
              AND direction = 'outbound'
        `).get(localUser.id, origin, peerUsername);

        if (existing) {
            db.prepare(`
                UPDATE peer_relationships
                SET status = 'active', secret_hash = ?, activated_at = CURRENT_TIMESTAMP, revoked_at = NULL
                WHERE id = ?
            `).run(secret, existing.id);
        } else {
            db.prepare(`
                INSERT INTO peer_relationships (
                    local_user_id, peer_origin, remote_username, remote_display_name,
                    direction, status, secret_hash, activated_at
                ) VALUES (?, ?, ?, ?, 'outbound', 'active', ?, CURRENT_TIMESTAMP)
            `).run(localUser.id, origin, peerUsername, peerUsername, secret);
        }

        res.json({ ok: true });
    } catch (err) {
        console.error('peer activate error:', err);
        res.status(500).json({ error: 'Internal error' });
    }
});

/** List unpublished admin-authored drafts for authenticated peer. */
router.get('/api/peers/books', (req, res) => {
    try {
        const auth = verifyInboundPeer(req);
        if (!auth) {
            return res.status(403).json({ error: 'Peer access denied' });
        }

        if (!isAdminUserId(auth.localUserId)) {
            return res.status(403).json({ error: 'Peer access requires an instance admin host' });
        }

        const books = db.prepare(`
            SELECT books.id, books.title, books.cover_path,
                   users.username AS author_username,
                   users.display_name AS author_display_name
            FROM books
            JOIN users ON books.author_id = users.id
            WHERE books.author_id = ? AND books.published = 0
            ORDER BY books.created_at DESC
        `).all(auth.localUserId);

        res.json({ books });
    } catch (err) {
        console.error('peer book list error:', err);
        res.status(500).json({ error: 'Internal error' });
    }
});

/** Fetch unpublished book for authenticated peer (metadata + EPUB stream). */
router.get('/api/peers/books/:id', async (req, res) => {
    try {
        const book = db.prepare('SELECT * FROM books WHERE id = ?').get(req.params.id);
        if (!book) return res.status(404).json({ error: 'Book not found' });

        if (!isAdminUserId(book.author_id)) {
            return res.status(403).json({ error: 'Peer access is limited to admin-authored works' });
        }

        const auth = verifyInboundApi(req, book.author_id);
        if (!auth) {
            return res.status(403).json({ error: 'Peer access denied' });
        }

        const abs = path.join(UPLOADS_DIR, book.filepath);
        if (!fs.existsSync(abs)) {
            return res.status(404).json({ error: 'EPUB file missing on disk' });
        }

        res.setHeader('Content-Type', 'application/epub+zip');
        res.setHeader('Content-Disposition', `inline; filename="${book.filepath}"`);
        res.setHeader('X-Vellum-Title', book.title || '');
        fs.createReadStream(abs).pipe(res);
    } catch (err) {
        console.error('peer book error:', err);
        res.status(500).json({ error: 'Internal error' });
    }
});

/** Inbound plain-text message from a peer instance admin. */
router.post('/api/peers/messages', express.json(), (req, res) => {
    try {
        const {
            target_username: targetUsername,
            sender_origin: senderOrigin,
            sender_username: senderUsername,
            body
        } = req.body || {};

        if (!targetUsername || !senderOrigin || !senderUsername) {
            return res.status(400).json({ error: 'target_username, sender_origin, sender_username required' });
        }

        const target = db.prepare('SELECT id, username, role FROM users WHERE username = ?').get(targetUsername);
        if (!target) return res.status(404).json({ error: 'Target user not found' });
        if (!isAdmin(target)) {
            return res.status(403).json({ error: 'Peer messages may only target instance admins' });
        }

        const auth = verifyInboundApi(req, target.id);
        if (!auth) return res.status(403).json({ error: 'Peer access denied' });

        const result = receivePeerMessage({
            targetUsername,
            senderOrigin,
            senderUsername,
            body,
        });

        if (!result.ok) return res.status(400).json({ error: result.error });
        res.json({ ok: true, id: result.id });
    } catch (err) {
        console.error('peer message error:', err);
        res.status(500).json({ error: 'Internal error' });
    }
});

/** Logged-in admin: initiate outbound peer request to remote instance. */
router.post('/settings/peers/request', ensureAuthenticated, verifyCsrf, async (req, res) => {
    if (!isAdmin(req.user)) {
        return adminDenied(req, res);
    }

    try {
        const peerOrigin = normalizePeerOrigin(req.body.peer_origin || '');
        const remoteUsername = (req.body.remote_username || '').trim();
        const message = typeof req.body.message === 'string' ? req.body.message.trim().slice(0, 500) : '';

        if (!peerOrigin || !remoteUsername) {
            return res.redirect('/settings?peer_error=Origin+and+username+required');
        }

        const localOrigin = getPublicBaseUrl();
        if (!localOrigin) {
            return res.redirect('/settings?peer_error=PUBLIC_BASE_URL+not+configured');
        }

        const result = await sendPeerRequest({
            targetOrigin: peerOrigin,
            targetUsername: remoteUsername,
            localUsername: req.user.username,
            localDisplayName: req.user.display_name,
            message
        });

        if (!result.ok) {
            return res.redirect(`/settings?peer_error=${encodeURIComponent(result.data?.error || 'Remote request failed')}`);
        }

        db.prepare(`
            INSERT INTO peer_relationships (
                local_user_id, peer_origin, remote_username, direction, status, request_message
            ) VALUES (?, ?, ?, 'outbound', 'pending', ?)
            ON CONFLICT(local_user_id, peer_origin, remote_username, direction)
            DO UPDATE SET status = 'pending', request_message = excluded.request_message, revoked_at = NULL
        `).run(req.user.id, peerOrigin, remoteUsername, message || null);

        res.redirect('/settings?peer_msg=Peer+request+sent');
    } catch (err) {
        console.error(err);
        res.redirect(`/settings?peer_error=${encodeURIComponent(err.message)}`);
    }
});

router.post('/collaborators/peer-accept/:id', ensureAuthenticated, verifyCsrf, async (req, res) => {
    if (!isAdmin(req.user)) {
        return adminDenied(req, res);
    }

    try {
        const rel = db.prepare(`
            SELECT * FROM peer_relationships
            WHERE id = ? AND local_user_id = ? AND direction = 'inbound' AND status = 'pending'
        `).get(req.params.id, req.user.id);

        if (!rel) {
            return res.redirect('/collaborators/inbox?error=Peer+request+not+found');
        }

        const secret = generateSecret();

        db.prepare(`
            UPDATE peer_relationships
            SET status = 'active', secret_hash = ?, activated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `).run(secret, rel.id);

        const notify = await notifyPeerActivated({
            targetOrigin: rel.peer_origin,
            targetUsername: rel.remote_username,
            localUsername: req.user.username,
            secret
        });

        if (!notify.ok) {
            console.warn('Peer activate notify failed:', notify.status, notify.data);
        }

        res.redirect('/collaborators/inbox?msg=Peer+request+accepted');
    } catch (err) {
        console.error(err);
        res.redirect('/collaborators/inbox?error=Peer+accept+failed');
    }
});

router.post('/collaborators/peer-reject/:id', ensureAuthenticated, verifyCsrf, (req, res) => {
    if (!isAdmin(req.user)) {
        return adminDenied(req, res);
    }

    const rel = db.prepare(`
        SELECT id FROM peer_relationships
        WHERE id = ? AND local_user_id = ? AND direction = 'inbound' AND status = 'pending'
    `).get(req.params.id, req.user.id);

    if (!rel) {
        return res.redirect('/collaborators/inbox?error=Peer+request+not+found');
    }

    db.prepare(`
        UPDATE peer_relationships SET status = 'rejected', revoked_at = CURRENT_TIMESTAMP WHERE id = ?
    `).run(rel.id);

    res.redirect('/collaborators/inbox?msg=Peer+request+rejected');
});

router.post('/settings/peers/revoke/:id', ensureAuthenticated, verifyCsrf, (req, res) => {
    if (!isAdmin(req.user)) {
        return adminDenied(req, res);
    }

    db.prepare(`
        UPDATE peer_relationships
        SET status = 'revoked', revoked_at = CURRENT_TIMESTAMP
        WHERE id = ? AND local_user_id = ?
    `).run(req.params.id, req.user.id);

    res.redirect('/settings?peer_msg=Peer+relationship+revoked');
});

module.exports = router;

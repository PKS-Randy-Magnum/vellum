'use strict';

const sanitizeHtml = require('sanitize-html');
const db = require('../db');
const { sendPeerMessageRemote } = require('./peer_client');
const { normalizePeerOrigin } = require('./instance');

const MAX_BODY = 2000;

function sanitizeBody(raw) {
    if (typeof raw !== 'string') return null;
    const stripped = sanitizeHtml(raw, { allowedTags: [], allowedAttributes: {} }).trim();
    if (!stripped) return null;
    return stripped.slice(0, MAX_BODY);
}

function countUnread(userId, userIsAdmin) {
    const instance = db.prepare(
        'SELECT COUNT(*) AS c FROM instance_messages WHERE recipient_id = ? AND read_at IS NULL'
    ).get(userId).c;
    if (!userIsAdmin) return instance;
    const peer = db.prepare(
        'SELECT COUNT(*) AS c FROM peer_messages WHERE local_user_id = ? AND read_at IS NULL'
    ).get(userId).c;
    return instance + peer;
}

function listInstanceUsers(excludeUserId) {
    return db.prepare(`
        SELECT id, username, display_name
        FROM users
        WHERE id != ?
        ORDER BY username COLLATE NOCASE ASC
    `).all(excludeUserId);
}

function listActivePeerTargets(localUserId) {
    return db.prepare(`
        SELECT id, peer_origin, remote_username, remote_display_name, direction
        FROM peer_relationships
        WHERE local_user_id = ? AND status = 'active'
        ORDER BY peer_origin, remote_username
    `).all(localUserId);
}

function listConversations(userId, userIsAdmin) {
    const threads = [];

    const instanceRows = db.prepare(`
        SELECT
            CASE WHEN sender_id = ? THEN recipient_id ELSE sender_id END AS other_id,
            MAX(created_at) AS last_at
        FROM instance_messages
        WHERE sender_id = ? OR recipient_id = ?
        GROUP BY other_id
        ORDER BY last_at DESC
    `).all(userId, userId, userId);

    for (const row of instanceRows) {
        const other = db.prepare('SELECT id, username, display_name FROM users WHERE id = ?').get(row.other_id);
        if (!other) continue;
        const unread = db.prepare(`
            SELECT COUNT(*) AS c FROM instance_messages
            WHERE recipient_id = ? AND sender_id = ? AND read_at IS NULL
        `).get(userId, other.id).c;
        const last = db.prepare(`
            SELECT body FROM instance_messages
            WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)
            ORDER BY created_at DESC LIMIT 1
        `).get(userId, other.id, other.id, userId);
        threads.push({
            kind: 'instance',
            userId: other.id,
            label: other.display_name || other.username,
            sublabel: other.username,
            lastPreview: last ? last.body.slice(0, 80) : '',
            unread,
            lastAt: row.last_at,
            href: `/collaborators/messages/${other.id}`,
        });
    }

    if (userIsAdmin) {
        const peerKeys = new Map();
        const inbound = db.prepare(`
            SELECT remote_origin, remote_username, MAX(created_at) AS last_at
            FROM peer_messages WHERE local_user_id = ?
            GROUP BY remote_origin, remote_username
        `).all(userId);
        const outbound = db.prepare(`
            SELECT remote_origin, remote_username, MAX(created_at) AS last_at
            FROM peer_messages_sent WHERE local_user_id = ?
            GROUP BY remote_origin, remote_username
        `).all(userId);

        for (const row of [...inbound, ...outbound]) {
            const key = `${row.remote_origin}\0${row.remote_username}`;
            const prev = peerKeys.get(key);
            if (!prev || row.last_at > prev.last_at) {
                peerKeys.set(key, row);
            }
        }

        for (const row of peerKeys.values()) {
            const rel = db.prepare(`
                SELECT id FROM peer_relationships
                WHERE local_user_id = ? AND peer_origin = ? AND remote_username = ?
                  AND status = 'active'
                LIMIT 1
            `).get(userId, row.remote_origin, row.remote_username);
            if (!rel) continue;

            const unread = db.prepare(`
                SELECT COUNT(*) AS c FROM peer_messages
                WHERE local_user_id = ? AND remote_origin = ? AND remote_username = ? AND read_at IS NULL
            `).get(userId, row.remote_origin, row.remote_username).c;

            const lastIn = db.prepare(`
                SELECT body, created_at FROM peer_messages
                WHERE local_user_id = ? AND remote_origin = ? AND remote_username = ?
                ORDER BY created_at DESC LIMIT 1
            `).get(userId, row.remote_origin, row.remote_username);
            const lastOut = db.prepare(`
                SELECT body, created_at FROM peer_messages_sent
                WHERE local_user_id = ? AND remote_origin = ? AND remote_username = ?
                ORDER BY created_at DESC LIMIT 1
            `).get(userId, row.remote_origin, row.remote_username);

            let lastPreview = '';
            let lastAt = row.last_at;
            if (lastIn && lastOut) {
                if (lastIn.created_at >= lastOut.created_at) {
                    lastPreview = lastIn.body;
                    lastAt = lastIn.created_at;
                } else {
                    lastPreview = lastOut.body;
                    lastAt = lastOut.created_at;
                }
            } else if (lastIn) {
                lastPreview = lastIn.body;
                lastAt = lastIn.created_at;
            } else if (lastOut) {
                lastPreview = lastOut.body;
                lastAt = lastOut.created_at;
            }

            threads.push({
                kind: 'peer',
                relId: rel.id,
                label: row.remote_username,
                sublabel: row.remote_origin,
                lastPreview: lastPreview.slice(0, 80),
                unread,
                lastAt,
                href: `/collaborators/messages/peer/${rel.id}`,
            });
        }
    }

    threads.sort((a, b) => String(b.lastAt).localeCompare(String(a.lastAt)));
    return threads;
}

function getInstanceThread(userId, otherUserId) {
    return db.prepare(`
        SELECT m.*, u.username AS sender_username
        FROM instance_messages m
        JOIN users u ON u.id = m.sender_id
        WHERE (m.sender_id = ? AND m.recipient_id = ?) OR (m.sender_id = ? AND m.recipient_id = ?)
        ORDER BY m.created_at ASC
    `).all(userId, otherUserId, otherUserId, userId);
}

function markInstanceThreadRead(recipientId, senderId) {
    db.prepare(`
        UPDATE instance_messages SET read_at = CURRENT_TIMESTAMP
        WHERE recipient_id = ? AND sender_id = ? AND read_at IS NULL
    `).run(recipientId, senderId);
}

function getPeerThread(localUserId, remoteOrigin, remoteUsername) {
    const inbound = db.prepare(`
        SELECT id, body, created_at, 'in' AS direction
        FROM peer_messages
        WHERE local_user_id = ? AND remote_origin = ? AND remote_username = ?
    `).all(localUserId, remoteOrigin, remoteUsername);
    const outbound = db.prepare(`
        SELECT id, body, created_at, 'out' AS direction
        FROM peer_messages_sent
        WHERE local_user_id = ? AND remote_origin = ? AND remote_username = ?
    `).all(localUserId, remoteOrigin, remoteUsername);
    return [...inbound, ...outbound].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
}

function markPeerThreadRead(localUserId, remoteOrigin, remoteUsername) {
    db.prepare(`
        UPDATE peer_messages SET read_at = CURRENT_TIMESTAMP
        WHERE local_user_id = ? AND remote_origin = ? AND remote_username = ? AND read_at IS NULL
    `).run(localUserId, remoteOrigin, remoteUsername);
}

function sendInstanceMessage(senderId, recipientId, body) {
    const text = sanitizeBody(body);
    if (!text) return { ok: false, error: 'Message cannot be empty.' };
    if (senderId === recipientId) return { ok: false, error: 'Cannot message yourself.' };

    const recipient = db.prepare('SELECT id FROM users WHERE id = ?').get(recipientId);
    if (!recipient) return { ok: false, error: 'Recipient not found.' };

    const info = db.prepare(`
        INSERT INTO instance_messages (sender_id, recipient_id, body) VALUES (?, ?, ?)
    `).run(senderId, recipientId, text);
    return { ok: true, id: info.lastInsertRowid };
}

async function sendPeerMessage(localUser, relId, body) {
    const text = sanitizeBody(body);
    if (!text) return { ok: false, error: 'Message cannot be empty.' };

    const rel = db.prepare(`
        SELECT * FROM peer_relationships
        WHERE id = ? AND local_user_id = ? AND status = 'active' AND secret_hash IS NOT NULL
    `).get(relId, localUser.id);

    if (!rel) return { ok: false, error: 'Peer relationship not found or inactive.' };

    const peerOrigin = normalizePeerOrigin(rel.peer_origin);
    if (!peerOrigin) return { ok: false, error: 'Invalid peer origin.' };

    const result = await sendPeerMessageRemote({
        targetOrigin: peerOrigin,
        targetUsername: rel.remote_username,
        localUsername: localUser.username,
        secret: rel.secret_hash,
        body: text,
    });

    if (!result.ok) {
        return { ok: false, error: result.data?.error || 'Remote message delivery failed.' };
    }

    db.prepare(`
        INSERT INTO peer_messages_sent (local_user_id, remote_origin, remote_username, body)
        VALUES (?, ?, ?, ?)
    `).run(localUser.id, peerOrigin, rel.remote_username, text);

    return { ok: true };
}

function receivePeerMessage({ targetUsername, senderOrigin, senderUsername, body }) {
    const text = sanitizeBody(body);
    if (!text) return { ok: false, error: 'Message cannot be empty.' };

    const origin = normalizePeerOrigin(senderOrigin);
    if (!origin || !senderUsername) return { ok: false, error: 'Invalid sender.' };

    const target = db.prepare('SELECT id, username, role FROM users WHERE username = ?').get(targetUsername);
    if (!target) return { ok: false, error: 'Target user not found.' };

    const { isAdmin } = require('./roles');
    if (!isAdmin(target)) return { ok: false, error: 'Peer messages may only target instance admins.' };

    const info = db.prepare(`
        INSERT INTO peer_messages (local_user_id, remote_origin, remote_username, body)
        VALUES (?, ?, ?, ?)
    `).run(target.id, origin, senderUsername, text);

    return { ok: true, id: info.lastInsertRowid };
}

module.exports = {
    sanitizeBody,
    countUnread,
    listInstanceUsers,
    listActivePeerTargets,
    listConversations,
    getInstanceThread,
    markInstanceThreadRead,
    getPeerThread,
    markPeerThreadRead,
    sendInstanceMessage,
    sendPeerMessage,
    receivePeerMessage,
};

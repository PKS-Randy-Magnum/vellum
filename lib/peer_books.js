'use strict';

const db = require('../db');
const { fetchRemoteBookList } = require('./peer_client');
const { normalizePeerOrigin } = require('./instance');

async function loadPeerDraftLibrary(localUserId, localUsername, relId) {
    const rel = db.prepare(`
        SELECT * FROM peer_relationships
        WHERE id = ? AND local_user_id = ? AND direction = 'outbound'
          AND status = 'active' AND secret_hash IS NOT NULL
    `).get(relId, localUserId);

    if (!rel) {
        return { ok: false, error: 'Peer relationship not found or inactive.' };
    }

    const peerOrigin = normalizePeerOrigin(rel.peer_origin);
    if (!peerOrigin) {
        return { ok: false, error: 'Invalid peer origin.' };
    }

    const result = await fetchRemoteBookList({
        peerOrigin,
        localUsername,
        secret: rel.secret_hash,
    });

    if (!result.ok) {
        return {
            ok: false,
            error: result.data?.error || `Remote list failed (${result.status})`,
        };
    }

    const books = (result.data && Array.isArray(result.data.books)) ? result.data.books : [];

    return {
        ok: true,
        rel,
        peerOrigin,
        books: books.map((b) => ({
            id: b.id,
            title: b.title,
            authorUsername: b.author_username,
            authorDisplayName: (b.author_display_name && b.author_display_name.trim())
                ? b.author_display_name.trim()
                : b.author_username,
            coverUrl: b.cover_path ? `${peerOrigin}/covers/${b.cover_path}` : null,
            readHref: `/read/remote/${rel.id}/${b.id}`,
        })),
    };
}

module.exports = { loadPeerDraftLibrary };

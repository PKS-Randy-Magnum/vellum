'use strict';

const db = require('../db');

/**
 * True if viewer may read target author's unpublished books/posts.
 * Author always has access; others need accepted access_requests.
 */
function canAccessAuthorDrafts(viewerUserId, authorId) {
    if (!viewerUserId || !authorId) return false;
    if (Number(viewerUserId) === Number(authorId)) return true;

    const row = db.prepare(`
        SELECT 1 FROM access_requests
        WHERE requester_id = ?
          AND target_user_id = ?
          AND status = 'accepted'
        LIMIT 1
    `).get(viewerUserId, authorId);

    return !!row;
}

function getCollaboratorStatus(viewerUserId, authorId) {
    if (!viewerUserId || !authorId) return null;
    if (Number(viewerUserId) === Number(authorId)) return 'self';

    const row = db.prepare(`
        SELECT status FROM access_requests
        WHERE requester_id = ? AND target_user_id = ?
        ORDER BY created_at DESC
        LIMIT 1
    `).get(viewerUserId, authorId);

    return row ? row.status : null;
}

function filterBooksForArchive(books, viewerUserId) {
    if (!viewerUserId) {
        return books.filter((b) => b.published === 1);
    }
    return books.filter(
        (b) => b.published === 1 || canAccessAuthorDrafts(viewerUserId, b.author_id)
    );
}

module.exports = {
    canAccessAuthorDrafts,
    getCollaboratorStatus,
    filterBooksForArchive,
};

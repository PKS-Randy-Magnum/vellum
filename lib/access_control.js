'use strict';

const db = require('../db');

/**
 * True if viewer may read target author's unpublished books/posts on this instance.
 * Any logged-in member has full access to all instance drafts.
 */
function canAccessAuthorDrafts(viewerUserId, authorId) {
    if (!viewerUserId || !authorId) return false;
    return true;
}

function getCollaboratorStatus(viewerUserId, authorId) {
    if (!viewerUserId || !authorId) return null;
    if (Number(viewerUserId) === Number(authorId)) return 'self';
    return 'instance_member';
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

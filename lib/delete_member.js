'use strict';

const fs = require('fs');
const path = require('path');
const db = require('../db');
const { UPLOADS_DIR, COVERS_DIR, PROFILES_DIR } = require('../config/paths');
const { isAdmin } = require('./roles');

function safeUnlink(filePath) {
    if (!filePath) return;
    try {
        const abs = path.isAbsolute(filePath)
            ? filePath
            : path.join(PROFILES_DIR, filePath);
        if (fs.existsSync(abs)) fs.unlinkSync(abs);
    } catch (err) {
        console.warn('delete_member: unlink failed', filePath, err.message);
    }
}

function unlinkUpload(name, dir) {
    if (!name) return;
    try {
        const abs = path.join(dir, name);
        if (fs.existsSync(abs)) fs.unlinkSync(abs);
    } catch (err) {
        console.warn('delete_member: unlink failed', name, err.message);
    }
}

/**
 * Delete a member and all of their content. Returns { ok, error }.
 */
function deleteMember(targetUserId, actingUser) {
    if (!actingUser || !isAdmin(actingUser)) {
        return { ok: false, error: 'Admin only' };
    }
    if (Number(targetUserId) === Number(actingUser.id)) {
        return { ok: false, error: 'Cannot delete your own account' };
    }

    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(targetUserId);
    if (!target) {
        return { ok: false, error: 'User not found' };
    }
    if (isAdmin(target)) {
        return { ok: false, error: 'Cannot delete an admin account' };
    }

    const books = db.prepare('SELECT id, filepath, cover_path FROM books WHERE author_id = ?').all(targetUserId);

    const run = db.transaction(() => {
        for (const book of books) {
            db.prepare('DELETE FROM comments WHERE book_id = ?').run(book.id);
            unlinkUpload(book.filepath, UPLOADS_DIR);
            unlinkUpload(book.cover_path, COVERS_DIR);
        }
        db.prepare('DELETE FROM books WHERE author_id = ?').run(targetUserId);
        db.prepare('DELETE FROM posts WHERE author_id = ?').run(targetUserId);
        db.prepare('DELETE FROM projects WHERE author_id = ?').run(targetUserId);
        db.prepare('DELETE FROM book_collections WHERE author_id = ?').run(targetUserId);
        db.prepare('DELETE FROM comments WHERE user_id = ?').run(targetUserId);
        db.prepare('DELETE FROM access_requests WHERE requester_id = ? OR target_user_id = ?').run(targetUserId, targetUserId);
        db.prepare('DELETE FROM peer_relationships WHERE local_user_id = ?').run(targetUserId);
        db.prepare('DELETE FROM users WHERE id = ?').run(targetUserId);
    });

    safeUnlink(target.avatar_path);
    safeUnlink(target.resume_path);
    run();

    return { ok: true };
}

module.exports = { deleteMember };

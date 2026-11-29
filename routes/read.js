const express = require('express');
const db = require('../db');
const path = require('path');
const fs = require('fs');
const router = express.Router();
const sanitizeHtml = require('sanitize-html');
const { canAccessAuthorDrafts } = require('../lib/access_control');
const { fetchRemoteBook } = require('../lib/peer_client');
const { getPublicBaseUrl } = require('../lib/instance');
const { isAdmin } = require('../lib/roles');
const { UPLOADS_DIR } = require('../config/paths');
const { getTipLinks } = require('../lib/tip_links');
const { buildPreviewHtml } = require('../lib/epub_first_page');

function draftAccessDenied(req, res) {
    if (req.accepts('html')) {
        return res.status(403).render('error', {
            message: 'You do not have access to this unpublished work.'
        });
    }
    return res.status(403).json({ error: 'Access denied' });
}

function assertDraftAccess(req, res, book) {
    if (book.published === 1) return true;
    if (!req.isAuthenticated()) {
        res.redirect('/auth/login');
        return false;
    }
    if (!canAccessAuthorDrafts(req.user.id, book.author_id)) {
        draftAccessDenied(req, res);
        return false;
    }
    return true;
}

/* GET Remote peer book reader (proxy) */
router.get('/remote/:relId/:bookId', async (req, res) => {
    if (!req.isAuthenticated()) return res.redirect('/auth/login');
    if (!isAdmin(req.user)) {
        return res.status(403).render('error', { message: 'Cross-instance peers are available to instance admins only.' });
    }

    const rel = db.prepare(`
        SELECT * FROM peer_relationships
        WHERE id = ? AND local_user_id = ? AND direction = 'outbound' AND status = 'active'
    `).get(req.params.relId, req.user.id);

    if (!rel || !rel.secret_hash) {
        return res.status(404).render('error', { message: 'Peer relationship not found or inactive.' });
    }

    const origin = getPublicBaseUrl();
    if (!origin) {
        return res.status(500).render('error', { message: 'PUBLIC_BASE_URL is not configured.' });
    }

    try {
        const remoteRes = await fetchRemoteBook({
            peerOrigin: rel.peer_origin,
            localUsername: req.user.username,
            secret: rel.secret_hash,
            bookId: req.params.bookId
        });

        const title = remoteRes.headers.get('x-vellum-title') || `Remote book ${req.params.bookId}`;
        res.render('reader/view', {
            book: {
                id: `remote-${rel.id}-${req.params.bookId}`,
                title,
                filepath: '',
                author_id: null
            },
            epubSource: `/read/remote/${rel.id}/${req.params.bookId}/epub`,
            comments: [],
            currentUser: req.user,
            isPublic: false,
            isRemote: true
        });
    } catch (err) {
        console.error(err);
        res.status(502).render('error', { message: 'Could not load remote book from peer instance.' });
    }
});

router.get('/remote/:relId/:bookId/epub', async (req, res) => {
    if (!req.isAuthenticated()) return res.status(401).send('Login required');
    if (!isAdmin(req.user)) return res.status(403).send('Admin only');

    const rel = db.prepare(`
        SELECT * FROM peer_relationships
        WHERE id = ? AND local_user_id = ? AND direction = 'outbound' AND status = 'active'
    `).get(req.params.relId, req.user.id);

    if (!rel || !rel.secret_hash) return res.status(404).send('Not found');

    try {
        const remoteRes = await fetchRemoteBook({
            peerOrigin: rel.peer_origin,
            localUsername: req.user.username,
            secret: rel.secret_hash,
            bookId: req.params.bookId
        });

        res.setHeader('Content-Type', remoteRes.headers.get('content-type') || 'application/epub+zip');
        const buf = Buffer.from(await remoteRes.arrayBuffer());
        res.send(buf);
    } catch (err) {
        console.error(err);
        res.status(502).send('Remote fetch failed');
    }
});

/* GET Local book EPUB stream (gated; replaces public /uploads) */
router.get('/:id/epub', (req, res) => {
    const book = db.prepare('SELECT * FROM books WHERE id = ?').get(req.params.id);
    if (!book) return res.status(404).send('Book not found');
    if (!assertDraftAccess(req, res, book)) return;

    const abs = path.join(UPLOADS_DIR, book.filepath);
    if (!fs.existsSync(abs)) return res.status(404).send('EPUB file missing');

    const stat = fs.statSync(abs);
    res.setHeader('Content-Type', 'application/epub+zip');
    res.setHeader('Content-Length', stat.size);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Disposition', `inline; filename="${path.basename(book.filepath)}"`);
    fs.createReadStream(abs).pipe(res);
});

/* First content page of an EPUB, for essay covers that have no image. */
router.get('/:id/preview', async (req, res) => {
    const book = db.prepare('SELECT * FROM books WHERE id = ?').get(req.params.id);
    if (!book) return res.status(404).send('Book not found');
    if (!assertDraftAccess(req, res, book)) return;

    const abs = path.join(UPLOADS_DIR, book.filepath);
    if (!fs.existsSync(abs)) return res.status(404).send('EPUB file missing');

    try {
        const html = await buildPreviewHtml(abs);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('X-Frame-Options', 'SAMEORIGIN');
        res.setHeader('Cache-Control', 'private, max-age=3600');
        res.send(html);
    } catch (err) {
        console.error(err);
        res.status(404).send('Preview unavailable');
    }
});

/* GET Reader Interface (Public Access Allowed) */
router.get('/:id', (req, res) => {
    const book = db.prepare('SELECT * FROM books WHERE id = ?').get(req.params.id);

    if (!book) return res.status(404).render('error', { message: 'Book not found' });

    if (!assertDraftAccess(req, res, book)) return;

    let isPublic = req.query.mode === 'public';
    if (!req.isAuthenticated()) isPublic = true;

    const comments = (!isPublic && req.isAuthenticated()) ? db.prepare(`
        SELECT comments.*, users.username
        FROM comments
        JOIN users ON comments.user_id = users.id
        WHERE book_id = ?
        ORDER BY created_at ASC
    `).all(book.id) : [];

    res.render('reader/view', {
        book: book,
        epubSource: `/uploads/${book.filepath}`,
        tipLinks: getTipLinks(book),
        comments: comments,
        currentUser: req.user || null,
        isPublic: isPublic,
        isRemote: false
    });
});

/* POST Save New Inkling (Auth Required) */
router.post('/:id/comment', (req, res, next) => {
    if (req.isAuthenticated()) return next();
    res.status(401).json({ error: 'Please login to comment' });
}, (req, res) => {
    const book = db.prepare('SELECT * FROM books WHERE id = ?').get(req.params.id);
    if (!book) return res.status(404).json({ error: 'Book not found' });
    if (!canAccessAuthorDrafts(req.user.id, book.author_id)) {
        return res.status(403).json({ error: 'Access denied' });
    }

    const { cfiRange, parentId } = req.body;
    const content = sanitizeHtml(req.body.content, { allowedTags: [], allowedAttributes: {} });
    const quote = sanitizeHtml(req.body.quote || '', { allowedTags: [], allowedAttributes: {} });

    try {
        const stmt = db.prepare('INSERT INTO comments (book_id, user_id, cfi_range, content, parent_id, quote) VALUES (?, ?, ?, ?, ?, ?)');
        const info = stmt.run(req.params.id, req.user.id, cfiRange, content, parentId || null, quote || '');

        res.json({
            id: info.lastInsertRowid,
            user_id: req.user.id,
            username: req.user.username,
            content: content,
            quote: quote,
            cfi_range: cfiRange,
            parent_id: parentId
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed' });
    }
});

router.delete('/:id/comment/:commentId', (req, res, next) => {
    if (req.isAuthenticated()) return next();
    res.status(401).json({ error: 'Unauthorized' });
}, (req, res) => {
    try {
        const stmt = db.prepare('DELETE FROM comments WHERE id = ? AND user_id = ?');
        const info = stmt.run(req.params.commentId, req.user.id);

        if (info.changes > 0) {
            res.json({ success: true });
        } else {
            res.status(403).json({ error: 'Unauthorized or not found' });
        }
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to delete' });
    }
});

module.exports = router;

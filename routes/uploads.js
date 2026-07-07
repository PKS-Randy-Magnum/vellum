'use strict';

const express = require('express');
const db = require('../db');
const path = require('path');
const fs = require('fs');
const { canAccessAuthorDrafts } = require('../lib/access_control');
const { UPLOADS_DIR } = require('../config/paths');

const router = express.Router();

function draftAccessDenied(req, res) {
    if (req.accepts('html')) {
        return res.status(403).send('Access denied');
    }
    return res.status(403).json({ error: 'Access denied' });
}

function assertDraftAccess(req, res, book) {
    if (book.published === 1) return true;
    if (!req.isAuthenticated || !req.isAuthenticated()) {
        res.status(401).send('Login required');
        return false;
    }
    if (!canAccessAuthorDrafts(req.user.id, book.author_id)) {
        draftAccessDenied(req, res);
        return false;
    }
    return true;
}

/* Gated EPUB stream by stored filename (replaces public static /uploads). */
router.get('/:filename', (req, res) => {
    const filename = path.basename(req.params.filename);
    if (!filename || filename !== req.params.filename) {
        return res.status(400).send('Invalid filename');
    }

    const book = db.prepare('SELECT * FROM books WHERE filepath = ?').get(filename);
    if (!book) return res.status(404).send('Book not found');
    if (!assertDraftAccess(req, res, book)) return;

    const abs = path.join(UPLOADS_DIR, filename);
    if (!fs.existsSync(abs)) return res.status(404).send('EPUB file missing');

    const stat = fs.statSync(abs);
    res.setHeader('Content-Type', 'application/epub+zip');
    res.setHeader('Content-Length', stat.size);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    fs.createReadStream(abs).pipe(res);
});

module.exports = router;

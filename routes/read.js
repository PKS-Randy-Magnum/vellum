const express = require('express');
const db = require('../db');
const router = express.Router();
const sanitizeHtml = require('sanitize-html');

/* GET Reader Interface (Public Access Allowed) */
router.get('/:id', (req, res) => {
    const book = db.prepare('SELECT * FROM books WHERE id = ?').get(req.params.id);
    
    if (!book) return res.status(404).render('error', { message: "Book not found" });

    // ACCESS CONTROL:
    // If book is Private (0), User MUST be logged in.
    if (book.published === 0 && !req.isAuthenticated()) {
        return res.redirect('/auth/login');
    }

    // Determine Mode
    // If user is NOT logged in, force 'public' mode (hide sidebar/tools)
    let isPublic = req.query.mode === 'public';
    if (!req.isAuthenticated()) isPublic = true;

    // Fetch Comments (Only show if logged in AND not in public mode)
    // Guests see an empty list []
    const comments = (!isPublic && req.isAuthenticated()) ? db.prepare(`
        SELECT comments.*, users.username 
        FROM comments 
        JOIN users ON comments.user_id = users.id 
        WHERE book_id = ? 
        ORDER BY created_at ASC
    `).all(book.id) : [];

    res.render('reader/view', { 
        book: book, 
        comments: comments, 
        currentUser: req.user || null,
        isPublic: isPublic
    });
});

/* POST Save New Inkling (Auth Required) */
router.post('/:id/comment', (req, res, next) => {
    if (req.isAuthenticated()) return next();
    res.status(401).json({ error: "Please login to comment" });
}, (req, res) => {
    const { cfiRange, parentId } = req.body;
    const content = sanitizeHtml(req.body.content, { allowedTags: [], allowedAttributes: {} });
    const quote = sanitizeHtml(req.body.quote || '', { allowedTags: [], allowedAttributes: {} });
    
    try {
        const stmt = db.prepare('INSERT INTO comments (book_id, user_id, cfi_range, content, parent_id, quote) VALUES (?, ?, ?, ?, ?, ?)');
        const info = stmt.run(req.params.id, req.user.id, cfiRange, content, parentId || null, quote || "");
        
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

/* DELETE Inkling (Auth Required) */
router.delete('/:id/comment/:commentId', (req, res, next) => {
    if (req.isAuthenticated()) return next();
    res.status(401).json({ error: "Unauthorized" });
}, (req, res) => {
    try {
        const stmt = db.prepare('DELETE FROM comments WHERE id = ? AND user_id = ?');
        const info = stmt.run(req.params.commentId, req.user.id);
        
        if (info.changes > 0) {
            res.json({ success: true });
        } else {
            res.status(403).json({ error: "Unauthorized or not found" });
        }
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to delete' });
    }
});

module.exports = router;

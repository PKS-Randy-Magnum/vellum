const express = require('express');
const db = require('../db');
const router = express.Router();
const { filterBooksForArchive } = require('../lib/access_control');

// Middleware: Block access if not logged in
function ensureAuthenticated(req, res, next) {
    if (req.isAuthenticated()) { return next(); }
    res.redirect('/auth/login');
}

/* GET Private Archive */
// Shows ALL books (Private & Public) to community members
router.get('/', ensureAuthenticated, (req, res) => {
    const allBooks = db.prepare(`
        SELECT books.*, users.username as author_name 
        FROM books 
        JOIN users ON books.author_id = users.id 
        ORDER BY created_at DESC
    `).all();

    const books = filterBooksForArchive(allBooks, req.user.id);

    // UPDATED: Renders the renamed 'archive.ejs' view with the correct title
    res.render('archive', { books: books, title: "Member Archive" });
});

module.exports = router;

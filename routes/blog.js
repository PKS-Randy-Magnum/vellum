const express = require('express');
const db = require('../db');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { docxToMarkdown } = require('../pandoc_util');
const { verifyCsrf } = require('../middleware/security');
const { UPLOADS_DIR } = require('../config/paths');
const router = express.Router();

const upload = multer({
  dest: path.join(UPLOADS_DIR, 'tmp'),
  limits: { fileSize: 60 * 1024 * 1024 },
  fileFilter: function(req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext !== '.docx') return cb(new Error('Only DOCX files are supported for import.'));
    cb(null, true);
  }
});

function ensureAuthenticated(req, res, next) {
  if (req.isAuthenticated()) return next();
  res.redirect('/auth/login');
}

function slugify(text) {
  return text.toString().toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\w\-]+/g, '')
    .replace(/\-\-+/g, '-')
    .trim();
}

// --- PUBLIC ROUTES ---

// GET /u/:username/blog — public blog listing
router.get('/u/:username/blog', (req, res) => {
  try {
    const author = db.prepare('SELECT * FROM users WHERE username = ?').get(req.params.username);
    if (!author) return res.status(404).render('error', { message: 'User not found' });

    const posts = db.prepare(`
      SELECT * FROM posts
      WHERE author_id = ? AND published = 1
      ORDER BY created_at DESC
    `).all(author.id);

    res.render('portfolio/blog', { author, posts, title: author.username + "'s Blog" });
  } catch (err) {
    console.error(err);
    res.status(500).send('Blog Error');
  }
});

// GET /u/:username/blog/:slug — single post
router.get('/u/:username/blog/:slug', (req, res) => {
  try {
    const author = db.prepare('SELECT * FROM users WHERE username = ?').get(req.params.username);
    if (!author) return res.status(404).render('error', { message: 'User not found' });

    const post = db.prepare(`
      SELECT * FROM posts
      WHERE author_id = ? AND slug = ? AND published = 1
    `).get(author.id, req.params.slug);

    if (!post) return res.status(404).render('error', { message: 'Post not found' });

    res.render('portfolio/post', { author, post, title: post.title });
  } catch (err) {
    console.error(err);
    res.status(500).send('Post Error');
  }
});

// --- AUTHOR DASHBOARD ROUTES ---

// GET /author/posts — manage posts
router.get('/author/posts', ensureAuthenticated, (req, res) => {
  const posts = db.prepare(`
    SELECT * FROM posts WHERE author_id = ? ORDER BY created_at DESC
  `).all(req.user.id);
  res.render('author/posts', { posts, user: req.user, title: 'Manage Posts' });
});

// GET /author/posts/new — new post form
router.get('/author/posts/new', ensureAuthenticated, (req, res) => {
  res.render('author/post_edit', { post: null, user: req.user, title: 'New Post', error: null });
});

// POST /author/posts/new — save new post (browser editor)
router.post('/author/posts/new', ensureAuthenticated, verifyCsrf, (req, res) => {
  try {
    const { title, content_md, published } = req.body;
    const slug = slugify(title) + '-' + Date.now();
    db.prepare(`
      INSERT INTO posts (author_id, title, slug, content_md, published)
      VALUES (?, ?, ?, ?, ?)
    `).run(req.user.id, title, slug, content_md, published ? 1 : 0);
    res.redirect('/author/posts');
  } catch (err) {
    console.error(err);
    res.render('author/post_edit', { post: null, user: req.user, title: 'New Post', error: err.message });
  }
});

// POST /author/posts/import — DOCX import
router.post('/author/posts/import', ensureAuthenticated, upload.single('docxfile'), verifyCsrf, async (req, res) => {
  try {
    if (!req.file) throw new Error('No file uploaded.');
    const { markdown } = await docxToMarkdown(req.file.path);
    try { fs.unlinkSync(req.file.path); } catch (e) {}
    const title = req.body.title || path.basename(req.file.originalname, '.docx');
    const slug = slugify(title) + '-' + Date.now();
    db.prepare(`
      INSERT INTO posts (author_id, title, slug, content_md, published)
      VALUES (?, ?, ?, ?, 0)
    `).run(req.user.id, title, slug, markdown);
    const post = db.prepare('SELECT * FROM posts WHERE slug = ?').get(slug);
    res.redirect('/author/posts/edit/' + post.id);
  } catch (err) {
    console.error(err);
    res.render('author/posts', {
      posts: db.prepare('SELECT * FROM posts WHERE author_id = ? ORDER BY created_at DESC').all(req.user.id),
      user: req.user,
      title: 'Manage Posts',
      error: err.message
    });
  }
});

// GET /author/posts/edit/:id — edit post form
router.get('/author/posts/edit/:id', ensureAuthenticated, (req, res) => {
  const post = db.prepare('SELECT * FROM posts WHERE id = ? AND author_id = ?').get(req.params.id, req.user.id);
  if (!post) return res.redirect('/author/posts');
  res.render('author/post_edit', { post, user: req.user, title: 'Edit Post', error: null });
});

// POST /author/posts/edit/:id — save edits
router.post('/author/posts/edit/:id', ensureAuthenticated, verifyCsrf, (req, res) => {
  try {
    const { title, content_md, published } = req.body;
    db.prepare(`
      UPDATE posts SET title = ?, content_md = ?, published = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND author_id = ?
    `).run(title, content_md, published ? 1 : 0, req.params.id, req.user.id);
    res.redirect('/author/posts');
  } catch (err) {
    console.error(err);
    const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
    res.render('author/post_edit', { post, user: req.user, title: 'Edit Post', error: err.message });
  }
});

// POST /author/posts/delete/:id — delete post
router.post('/author/posts/delete/:id', ensureAuthenticated, verifyCsrf, (req, res) => {
  try {
    db.prepare('DELETE FROM posts WHERE id = ? AND author_id = ?').run(req.params.id, req.user.id);
  } catch (err) {
    console.error(err);
  }
  res.redirect('/author/posts');
});

// POST /author/posts/toggle/:id — publish/unpublish
router.post('/author/posts/toggle/:id', ensureAuthenticated, verifyCsrf, (req, res) => {
  try {
    const post = db.prepare('SELECT * FROM posts WHERE id = ? AND author_id = ?').get(req.params.id, req.user.id);
    if (post) {
      db.prepare('UPDATE posts SET published = ? WHERE id = ?').run(post.published ? 0 : 1, post.id);
    }
  } catch (err) {
    console.error(err);
  }
  res.redirect('/author/posts');
});

module.exports = router;

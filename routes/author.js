const express = require('express');
const multer = require('multer');
const path = require('path');
const db = require('../db');
const fs = require('fs');
const { docxToMarkdown, markdownToEpub, stripDocxFrontMatter } = require('../pandoc_util');
const { verifyCsrf } = require('../middleware/security');
const { UPLOADS_DIR, COVERS_DIR, PROFILES_DIR } = require('../config/paths');
const {
    validateWorkType,
    validateBookCollectionAssignment
} = require('../lib/collection_validation');
const { normalizeOptionalUrl } = require('../lib/urls');

const router = express.Router();

router.use('/collections', require('./collections'));

const storage = multer.diskStorage({
  destination: function(req, file, cb) {
    if (file.fieldname === 'bookfile') {
      cb(null, UPLOADS_DIR);
    } else if (file.fieldname === 'coverfile') {
      cb(null, COVERS_DIR);
    } else if (file.fieldname === 'avatarfile') {
      cb(null, PROFILES_DIR);
    }
  },
  filename: function(req, file, cb) {
    cb(null, file.fieldname + '-' + Date.now() + path.extname(file.originalname));
  }
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 60 * 1024 * 1024 },
  fileFilter: function(req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase();
    if (file.fieldname === 'bookfile') {
      if (!['.epub', '.docx'].includes(ext)) {
        return cb(new Error('Book must be an EPUB or DOCX file.'));
      }
    } else if (file.fieldname === 'coverfile' || file.fieldname === 'avatarfile') {
      if (!['.jpg', '.jpeg', '.png'].includes(ext)) {
        return cb(new Error('Image must be JPG or PNG.'));
      }
    }
    cb(null, true);
  }
});

function ensureAuthenticated(req, res, next) {
  if (req.isAuthenticated()) { return next(); }
  res.redirect('/auth/login');
}

function parseWorkType(body) {
  const requested = body.work_type;
  const workType = ['novel', 'short_story', 'essay'].includes(requested) ? requested : 'novel';
  return validateWorkType(workType).ok ? workType : 'novel';
}

function getCollectionsForWorkType(authorId, workType) {
  if (workType === 'essay') return [];
  const kind = workType === 'novel' ? 'series' : 'anthology';
  return db.prepare(`
    SELECT id, title, kind FROM book_collections
    WHERE author_id = ? AND kind = ?
    ORDER BY title COLLATE NOCASE ASC
  `).all(authorId, kind);
}

function applyCollectionFields(bookId, authorId, body) {
  const book = db.prepare('SELECT * FROM books WHERE id = ? AND author_id = ?').get(bookId, authorId);
  const collectionIdRaw = body.collection_id;
  const collectionId = collectionIdRaw ? parseInt(collectionIdRaw, 10) : null;
  const positionRaw = body.position_in_collection;
  const position = positionRaw ? parseInt(positionRaw, 10) : null;

  if (!book || book.work_type === 'essay' || !collectionId) {
    db.prepare(`
      UPDATE books SET collection_id = NULL, position_in_collection = NULL
      WHERE id = ? AND author_id = ?
    `).run(bookId, authorId);
    return;
  }

  if (!Number.isInteger(position) || position < 1) {
    throw new Error('Position in collection is required when assigning a collection.');
  }

  const collection = db.prepare('SELECT * FROM book_collections WHERE id = ? AND author_id = ?').get(collectionId, authorId);
  const check = validateBookCollectionAssignment(book, collection);
  if (!check.ok) throw new Error(check.error);

  const conflict = db.prepare(`
    SELECT id FROM books
    WHERE collection_id = ? AND position_in_collection = ? AND id != ? AND author_id = ?
  `).get(collectionId, position, bookId, authorId);
  if (conflict) {
    throw new Error('That position is already used in this collection.');
  }

  db.prepare(`
    UPDATE books SET collection_id = ?, position_in_collection = ?
    WHERE id = ? AND author_id = ?
  `).run(collectionId, position, bookId, authorId);
}

function buildDashboardQuery(filter, authorId) {
  let sql = `
    SELECT b.*, c.title AS collection_title
    FROM books b
    LEFT JOIN book_collections c ON c.id = b.collection_id
    WHERE b.author_id = ?
  `;
  const params = [authorId];

  if (filter === 'novel') {
    sql += " AND b.work_type = 'novel'";
  } else if (filter === 'short_story') {
    sql += " AND b.work_type = 'short_story'";
  } else if (filter === 'essay') {
    sql += " AND b.work_type = 'essay'";
  } else if (filter === 'in_collection') {
    sql += ' AND b.collection_id IS NOT NULL';
  } else if (filter === 'standalone') {
    sql += ' AND b.collection_id IS NULL';
  }

  sql += ' ORDER BY b.created_at DESC';
  return db.prepare(sql).all(...params);
}

// 1. Dashboard
router.get('/', ensureAuthenticated, (req, res) => {
  const filter = typeof req.query.filter === 'string' ? req.query.filter : 'all';
  const allowed = ['all', 'novel', 'short_story', 'essay', 'in_collection', 'standalone'];
  const activeFilter = allowed.includes(filter) ? filter : 'all';
  const books = buildDashboardQuery(activeFilter, req.user.id);
  res.render('author/dashboard', {
    books,
    user: req.user,
    filter: activeFilter,
    recompiled: req.query.recompiled === '1',
    replaced: req.query.replaced === '1',
  });
});

// 2. Upload Page
router.get('/upload', ensureAuthenticated, (req, res) => {
  const collections = db.prepare(`
    SELECT id, title, kind FROM book_collections
    WHERE author_id = ?
    ORDER BY kind, title COLLATE NOCASE ASC
  `).all(req.user.id);
  res.render('author/upload', { collections });
});

// 3. Handle Upload (EPUB or DOCX -> SSOT)
router.post(
  '/upload',
  ensureAuthenticated,
  upload.fields([
    { name: 'bookfile', maxCount: 1 },
    { name: 'coverfile', maxCount: 1 }
  ]),
  verifyCsrf,
  async (req, res) => {
    const collections = db.prepare(`
      SELECT id, title, kind FROM book_collections
      WHERE author_id = ?
      ORDER BY kind, title COLLATE NOCASE ASC
    `).all(req.user.id);

    try {
      if (!req.files || !req.files['bookfile']) {
        throw new Error('Book file is required.');
      }

      const workType = parseWorkType(req.body);
      const bookFile  = req.files['bookfile'][0];
      const coverFile = req.files['coverfile'] ? req.files['coverfile'][0] : null;
      const coverFilename = coverFile ? coverFile.filename : null;
      const ext       = path.extname(bookFile.originalname).toLowerCase();

      let contentMd = null;
      let finalEpubFilename = null;
      let sourceType = null;

      if (ext === '.docx') {
        const absInput = bookFile.path;
        const { markdown } = await docxToMarkdown(absInput);
        contentMd = stripDocxFrontMatter(markdown);
        sourceType = 'docx';

        const baseName = `book-${Date.now()}`;
        const coverAbs = coverFilename ? path.join(COVERS_DIR, coverFilename) : null;
        finalEpubFilename = await markdownToEpub(contentMd, baseName, {
          title: req.body.title,
          coverPath: coverAbs
        });

        try { fs.unlinkSync(absInput); } catch (e) {}
      } else {
        sourceType = 'epub';
        finalEpubFilename = bookFile.filename;
      }

      const stmt = db.prepare(`
        INSERT INTO books (
          title,
          author_id,
          filepath,
          cover_path,
          description,
          published,
          content_md,
          source_type,
          last_compiled,
          work_type
        )
        VALUES (?, ?, ?, ?, ?, 0, ?, ?, CURRENT_TIMESTAMP, ?)
      `);

      const result = stmt.run(
        req.body.title,
        req.user.id,
        finalEpubFilename,
        coverFilename,
        req.body.description || '',
        contentMd,
        sourceType,
        workType
      );

      applyCollectionFields(result.lastInsertRowid, req.user.id, req.body);

      res.redirect('/author');
    } catch (err) {
      console.error(err);
      if (req.files) {
        if (req.files['bookfile']) {
          try { fs.unlinkSync(req.files['bookfile'][0].path); } catch (e) {}
        }
        if (req.files['coverfile']) {
          try { fs.unlinkSync(req.files['coverfile'][0].path); } catch (e) {}
        }
      }
      res.render('author/upload', { error: err.message || 'Upload failed.', collections });
    }
  }
);

// 4. Delete Book
router.post('/delete/:id', ensureAuthenticated, verifyCsrf, (req, res) => {
  try {
    const book = db
      .prepare('SELECT * FROM books WHERE id = ? AND author_id = ?')
      .get(req.params.id, req.user.id);

    if (book) {
      try { fs.unlinkSync(path.join(UPLOADS_DIR, book.filepath)); } catch (e) {}
      if (book.cover_path) {
        try { fs.unlinkSync(path.join(COVERS_DIR, book.cover_path)); } catch (e) {}
      }

      db.prepare('DELETE FROM comments WHERE book_id = ?').run(book.id);
      db.prepare('DELETE FROM books WHERE id = ?').run(book.id);
    }
  } catch (err) {
    console.error('Delete Error:', err.message);
  }
  res.redirect('/author');
});

// 5. Toggle Publish Status
router.post('/toggle-publish/:id', ensureAuthenticated, verifyCsrf, (req, res) => {
  try {
    const book = db
      .prepare('SELECT * FROM books WHERE id = ? AND author_id = ?')
      .get(req.params.id, req.user.id);
    if (book) {
      const newStatus = book.published ? 0 : 1;
      db.prepare('UPDATE books SET published = ? WHERE id = ?').run(newStatus, book.id);
    }
  } catch (err) {
    console.error(err);
  }
  res.redirect('/author');
});

// 6. Show Edit Page
router.get('/edit/:id', ensureAuthenticated, (req, res) => {
  const book = db
    .prepare('SELECT * FROM books WHERE id = ? AND author_id = ?')
    .get(req.params.id, req.user.id);
  if (!book) return res.redirect('/author');

  const collections = getCollectionsForWorkType(req.user.id, book.work_type || 'novel');
  res.render('author/edit', { book, collections, error: null });
});

// 7. Handle Edit Submission
router.post('/edit/:id', ensureAuthenticated, upload.single('coverfile'), verifyCsrf, (req, res) => {
  const book = db
    .prepare('SELECT * FROM books WHERE id = ? AND author_id = ?')
    .get(req.params.id, req.user.id);
  if (!book) return res.redirect('/author');

  const workType = parseWorkType(req.body);
  const collections = getCollectionsForWorkType(req.user.id, workType);

  try {
    let newCoverPath = book.cover_path;

    if (req.file) {
      if (book.cover_path) {
        try { fs.unlinkSync(path.join(COVERS_DIR, book.cover_path)); } catch (e) {}
      }
      newCoverPath = req.file.filename;
    }

    db.prepare(`
      UPDATE books SET title = ?, description = ?, cover_path = ?, work_type = ?,
        tip_paypal_url = ?, tip_venmo_url = ?
      WHERE id = ?
    `).run(
      req.body.title,
      req.body.description || '',
      newCoverPath,
      workType,
      normalizeOptionalUrl(req.body.tip_paypal_url),
      normalizeOptionalUrl(req.body.tip_venmo_url),
      book.id
    );

    applyCollectionFields(book.id, req.user.id, req.body);

    res.redirect('/author');
  } catch (err) {
    console.error(err);
    res.render('author/edit', {
      book: {
        ...book,
        title: req.body.title,
        description: req.body.description,
        work_type: workType,
        collection_id: req.body.collection_id || null,
        position_in_collection: req.body.position_in_collection || null
      },
      collections,
      error: err.message || 'Could not save changes.'
    });
  }
});

// 8. Show Settings Page
router.get('/settings', ensureAuthenticated, (req, res) => {
  res.redirect('/settings');
});

// 9. Handle Settings Save
router.post('/settings', ensureAuthenticated, upload.single('avatarfile'), verifyCsrf, (req, res) => {
  res.redirect(307, '/settings/update');
});

// 10. Recompile from Markdown
router.post('/recompile/:id', ensureAuthenticated, verifyCsrf, async (req, res) => {
  try {
    const book = db
      .prepare('SELECT * FROM books WHERE id = ? AND author_id = ?')
      .get(req.params.id, req.user.id);

    if (!book || !book.content_md) {
      return res.redirect('/author');
    }

    const cleanedMd = stripDocxFrontMatter(book.content_md);
    const baseName = `book-${book.id}-${Date.now()}`;
    const coverAbs = book.cover_path && fs.existsSync(path.join(COVERS_DIR, book.cover_path))
      ? path.join(COVERS_DIR, book.cover_path)
      : null;
    const newEpub = await markdownToEpub(cleanedMd, baseName, {
      title: book.title,
      coverPath: coverAbs
    });
    const oldFilepath = book.filepath;

    db.prepare(`
      UPDATE books
      SET content_md = ?, filepath = ?, last_compiled = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(cleanedMd, newEpub, book.id);

    if (oldFilepath && oldFilepath !== newEpub) {
      try { fs.unlinkSync(path.join(UPLOADS_DIR, oldFilepath)); } catch (e) {}
    }

    res.redirect('/author?recompiled=1');
  } catch (err) {
    console.error(err);
    res.redirect('/author');
  }
});

// 11. Replace book file (DOCX or EPUB) in place — keeps id, publish state, comments
router.post(
  '/replace-file/:id',
  ensureAuthenticated,
  upload.single('bookfile'),
  verifyCsrf,
  async (req, res) => {
    const book = db
      .prepare('SELECT * FROM books WHERE id = ? AND author_id = ?')
      .get(req.params.id, req.user.id);

    if (!book) {
      if (req.file) {
        try { fs.unlinkSync(req.file.path); } catch (e) {}
      }
      return res.redirect('/author');
    }

    const collections = getCollectionsForWorkType(req.user.id, book.work_type || 'novel');

    try {
      if (!req.file) {
        throw new Error('Book file is required.');
      }

      const ext = path.extname(req.file.originalname).toLowerCase();
      const oldFilepath = book.filepath;
      let contentMd = null;
      let sourceType = null;
      let finalEpubFilename = null;

      if (ext === '.docx') {
        const { markdown } = await docxToMarkdown(req.file.path);
        contentMd = stripDocxFrontMatter(markdown);
        sourceType = 'docx';

        const coverAbs = book.cover_path && fs.existsSync(path.join(COVERS_DIR, book.cover_path))
          ? path.join(COVERS_DIR, book.cover_path)
          : null;
        finalEpubFilename = await markdownToEpub(contentMd, `book-${book.id}-${Date.now()}`, {
          title: book.title,
          coverPath: coverAbs
        });

        try { fs.unlinkSync(req.file.path); } catch (e) {}
      } else if (ext === '.epub') {
        sourceType = 'epub';
        contentMd = null;
        finalEpubFilename = req.file.filename;
      } else {
        throw new Error('Book must be an EPUB or DOCX file.');
      }

      db.prepare(`
        UPDATE books
        SET filepath = ?, content_md = ?, source_type = ?, last_compiled = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(finalEpubFilename, contentMd, sourceType, book.id);

      if (oldFilepath && oldFilepath !== finalEpubFilename) {
        try { fs.unlinkSync(path.join(UPLOADS_DIR, oldFilepath)); } catch (e) {}
      }

      res.redirect('/author?replaced=1');
    } catch (err) {
      console.error(err);
      if (req.file) {
        try { fs.unlinkSync(req.file.path); } catch (e) {}
      }
      res.render('author/edit', {
        book,
        collections,
        error: err.message || 'Could not replace book file.'
      });
    }
  }
);

module.exports = router;

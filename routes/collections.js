const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const db = require('../db');
const { verifyCsrf } = require('../middleware/security');
const { COVERS_DIR } = require('../config/paths');
const {
    validateKind,
    validateBookCollectionAssignment,
    parseMemberAssignments,
    expectedWorkType,
    slugify
} = require('../lib/collection_validation');

const router = express.Router();

const storage = multer.diskStorage({
    destination: function(req, file, cb) {
        cb(null, COVERS_DIR);
    },
    filename: function(req, file, cb) {
        cb(null, 'collection-' + Date.now() + path.extname(file.originalname));
    }
});

const upload = multer({
    storage,
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: function(req, file, cb) {
        const ext = path.extname(file.originalname).toLowerCase();
        if (!['.jpg', '.jpeg', '.png'].includes(ext)) {
            return cb(new Error('Cover must be JPG or PNG.'));
        }
        cb(null, true);
    }
});

function ensureAuthenticated(req, res, next) {
    if (req.isAuthenticated()) return next();
    res.redirect('/auth/login');
}

function uniqueSlug(authorId, title, excludeId) {
    let base = slugify(title) || 'collection';
    let slug = base;
    let n = 2;
    while (true) {
        const existing = excludeId
            ? db.prepare('SELECT id FROM book_collections WHERE author_id = ? AND slug = ? AND id != ?').get(authorId, slug, excludeId)
            : db.prepare('SELECT id FROM book_collections WHERE author_id = ? AND slug = ?').get(authorId, slug);
        if (!existing) return slug;
        slug = `${base}-${n}`;
        n += 1;
    }
}

function getCollection(id, authorId) {
    return db.prepare('SELECT * FROM book_collections WHERE id = ? AND author_id = ?').get(id, authorId);
}

function getEligibleBooks(authorId, kind, collectionId) {
    const workType = expectedWorkType(kind);
    return db.prepare(`
        SELECT * FROM books
        WHERE author_id = ?
          AND work_type = ?
          AND (collection_id IS NULL OR collection_id = ?)
        ORDER BY title COLLATE NOCASE ASC
    `).all(authorId, workType, collectionId || null);
}

function getCurrentMembers(collectionId) {
    return db.prepare(`
        SELECT * FROM books
        WHERE collection_id = ?
        ORDER BY position_in_collection ASC
    `).all(collectionId);
}

function applyMemberAssignments(collectionId, members, authorId) {
    const clearOthers = db.prepare(`
        UPDATE books
        SET collection_id = NULL, position_in_collection = NULL
        WHERE author_id = ? AND collection_id = ?
    `);
    const assign = db.prepare(`
        UPDATE books
        SET collection_id = ?, position_in_collection = ?
        WHERE id = ? AND author_id = ?
    `);

    const tx = db.transaction(() => {
        clearOthers.run(authorId, collectionId);
        for (const m of members) {
            assign.run(collectionId, m.position, m.bookId, authorId);
        }
    });
    tx();
}

// GET /author/collections
router.get('/', ensureAuthenticated, (req, res) => {
    const collections = db.prepare(`
        SELECT c.*,
            (SELECT COUNT(*) FROM books b WHERE b.collection_id = c.id) AS member_count
        FROM book_collections c
        WHERE c.author_id = ?
        ORDER BY c.created_at DESC
    `).all(req.user.id);

    res.render('author/collections', { collections });
});

// GET /author/collections/new
router.get('/new', ensureAuthenticated, (req, res) => {
    res.render('author/collection_edit', {
        collection: null,
        eligibleBooks: [],
        currentMembers: [],
        error: null
    });
});

// POST /author/collections/new
router.post('/new', ensureAuthenticated, upload.single('coverfile'), verifyCsrf, (req, res) => {
    try {
        const kindCheck = validateKind(req.body.kind);
        if (!kindCheck.ok) throw new Error(kindCheck.error);

        const title = (req.body.title || '').trim();
        if (!title) throw new Error('Title is required.');

        const slug = uniqueSlug(req.user.id, title);
        const coverPath = req.file ? req.file.filename : null;

        const result = db.prepare(`
            INSERT INTO book_collections (author_id, title, slug, kind, description, cover_path)
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(
            req.user.id,
            title,
            slug,
            req.body.kind,
            (req.body.description || '').trim(),
            coverPath
        );

        res.redirect(`/author/collections/edit/${result.lastInsertRowid}`);
    } catch (err) {
        console.error(err);
        if (req.file) {
            try { fs.unlinkSync(req.file.path); } catch (e) {}
        }
        res.render('author/collection_edit', {
            collection: {
                title: req.body.title,
                kind: req.body.kind,
                description: req.body.description
            },
            eligibleBooks: [],
            currentMembers: [],
            error: err.message || 'Could not create collection.'
        });
    }
});

// GET /author/collections/edit/:id
router.get('/edit/:id', ensureAuthenticated, (req, res) => {
    const collection = getCollection(req.params.id, req.user.id);
    if (!collection) return res.redirect('/author/collections');

    const eligibleBooks = getEligibleBooks(req.user.id, collection.kind, collection.id);
    const currentMembers = getCurrentMembers(collection.id);
    const memberIds = new Set(currentMembers.map((b) => b.id));
    const allBooks = [...currentMembers];
    for (const b of eligibleBooks) {
        if (!memberIds.has(b.id)) allBooks.push(b);
    }
    allBooks.sort((a, b) => a.title.localeCompare(b.title));

    res.render('author/collection_edit', {
        collection,
        eligibleBooks: allBooks,
        currentMembers,
        error: null
    });
});

// POST /author/collections/edit/:id
router.post('/edit/:id', ensureAuthenticated, upload.single('coverfile'), verifyCsrf, (req, res) => {
    const collection = getCollection(req.params.id, req.user.id);
    if (!collection) return res.redirect('/author/collections');

    try {
        const kindCheck = validateKind(req.body.kind);
        if (!kindCheck.ok) throw new Error(kindCheck.error);

        const title = (req.body.title || '').trim();
        if (!title) throw new Error('Title is required.');

        let newCoverPath = collection.cover_path;
        if (req.file) {
            if (collection.cover_path) {
                try { fs.unlinkSync(path.join(COVERS_DIR, collection.cover_path)); } catch (e) {}
            }
            newCoverPath = req.file.filename;
        }

        const slug = collection.title === title
            ? collection.slug
            : uniqueSlug(req.user.id, title, collection.id);

        db.prepare(`
            UPDATE book_collections
            SET title = ?, slug = ?, kind = ?, description = ?, cover_path = ?
            WHERE id = ? AND author_id = ?
        `).run(
            title,
            slug,
            req.body.kind,
            (req.body.description || '').trim(),
            newCoverPath,
            collection.id,
            req.user.id
        );

        const updated = getCollection(collection.id, req.user.id);
        const eligibleBooks = getEligibleBooks(req.user.id, updated.kind, updated.id);
        const currentMembers = getCurrentMembers(updated.id);
        const memberIds = new Set(currentMembers.map((b) => b.id));
        const allBooks = [...currentMembers];
        for (const b of eligibleBooks) {
            if (!memberIds.has(b.id)) allBooks.push(b);
        }

        const parsed = parseMemberAssignments(req.body, allBooks, updated.id);
        if (!parsed.ok) throw new Error(parsed.error);

        for (const m of parsed.members) {
            const book = db.prepare('SELECT * FROM books WHERE id = ? AND author_id = ?').get(m.bookId, req.user.id);
            if (!book) throw new Error('Invalid book selection.');
            const assignCheck = validateBookCollectionAssignment(book, updated);
            if (!assignCheck.ok) throw new Error(assignCheck.error);
        }

        applyMemberAssignments(updated.id, parsed.members, req.user.id);

        res.redirect('/author/collections');
    } catch (err) {
        console.error(err);
        if (req.file) {
            try { fs.unlinkSync(req.file.path); } catch (e) {}
        }
        const eligibleBooks = getEligibleBooks(req.user.id, req.body.kind || collection.kind, collection.id);
        const currentMembers = getCurrentMembers(collection.id);
        res.render('author/collection_edit', {
            collection: {
                ...collection,
                title: req.body.title,
                kind: req.body.kind,
                description: req.body.description
            },
            eligibleBooks,
            currentMembers,
            error: err.message || 'Could not save collection.'
        });
    }
});

// POST /author/collections/delete/:id
router.post('/delete/:id', ensureAuthenticated, verifyCsrf, (req, res) => {
    try {
        const collection = getCollection(req.params.id, req.user.id);
        if (collection) {
            db.prepare(`
                UPDATE books SET collection_id = NULL, position_in_collection = NULL
                WHERE collection_id = ? AND author_id = ?
            `).run(collection.id, req.user.id);

            if (collection.cover_path) {
                try { fs.unlinkSync(path.join(COVERS_DIR, collection.cover_path)); } catch (e) {}
            }

            db.prepare('DELETE FROM book_collections WHERE id = ? AND author_id = ?').run(collection.id, req.user.id);
        }
    } catch (err) {
        console.error(err);
    }
    res.redirect('/author/collections');
});

module.exports = router;

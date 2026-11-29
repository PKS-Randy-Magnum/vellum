const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('../db');
const { render: renderMd } = require('../lib/mini_markdown');
const { groupBooksForProfile, partLabel } = require('../lib/book_grouping');
const { parseTechTagsJson } = require('../lib/project_tags');
const { getInstanceOwnerUsername } = require('../lib/roles');
const { DATA_DIR } = require('../config/paths');
const router = express.Router();

const WELCOME_MD_PATH = path.join(DATA_DIR, 'welcome.md');

function readWelcomeHtml() {
    try {
        const md = fs.readFileSync(WELCOME_MD_PATH, 'utf8');
        return renderMd(md);
    } catch {
        return '';
    }
}

function parseLinksJson(raw) {
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed
            .filter(x => x && typeof x === 'object')
            .map(x => ({
                label: typeof x.label === 'string' ? x.label.trim() : '',
                url: typeof x.url === 'string' ? x.url.trim() : ''
            }))
            .filter(x => x.label && x.url);
    } catch {
        return [];
    }
}

function siteOwnerUsername() {
    return getInstanceOwnerUsername();
}

/* GET Welcome (about the site itself, not the site owner) */
router.get('/', (req, res) => {
    try {
        res.render('welcome', {
            welcomeHtml: readWelcomeHtml(),
            title: 'Welcome',
            showEditHint: req.isAuthenticated() &&
                req.user.username === siteOwnerUsername()
        });
    } catch (err) {
        console.error(err);
        res.status(500).send('Welcome Error');
    }
});

/* GET Public Library (Shelves) */
router.get('/library', (req, res) => {
    try {
        const books = db.prepare(`
            SELECT books.*, users.username as author_name
            FROM books
            JOIN users ON books.author_id = users.id
            WHERE books.published = 1
            ORDER BY users.username ASC, books.created_at DESC
        `).all();

        const posts = db.prepare(`
            SELECT posts.*, users.username as author_name
            FROM posts
            JOIN users ON posts.author_id = users.id
            WHERE posts.published = 1
            ORDER BY users.username ASC, posts.created_at DESC
        `).all();

        const shelves = {};

        function shelfFor(name) {
            if (!shelves[name]) {
                shelves[name] = { essays: [], books: [], posts: [] };
            }
            return shelves[name];
        }

        books.forEach(book => {
            const shelf = shelfFor(book.author_name);
            if (book.work_type === 'essay') shelf.essays.push(book);
            else shelf.books.push(book);
        });

        posts.forEach(post => {
            shelfFor(post.author_name).posts.push(post);
        });

        res.render('index', { shelves: shelves, title: 'Public Library' });
    } catch (err) {
        console.error(err);
        res.status(500).send('Library Error');
    }
});

/* GET Author Directory (lists all users; click goes to /u/:username) */
router.get('/authors', (req, res) => {
    try {
        const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
        const like = `%${q.replace(/%/g, '\\%').replace(/_/g, '\\_')}%`;

        const authors = db.prepare(`
            SELECT
                u.id,
                u.username,
                u.display_name,
                u.headline,
                u.avatar_path,
                COALESCE(b.published_books, 0) AS published_books,
                COALESCE(b.published_essays, 0) AS published_essays,
                COALESCE(p.published_posts, 0) AS published_posts
            FROM users u
            LEFT JOIN (
                SELECT author_id,
                    SUM(CASE WHEN work_type = 'essay' THEN 1 ELSE 0 END) AS published_essays,
                    SUM(CASE WHEN work_type IS NULL OR work_type != 'essay' THEN 1 ELSE 0 END) AS published_books
                FROM books
                WHERE published = 1
                GROUP BY author_id
            ) b ON b.author_id = u.id
            LEFT JOIN (
                SELECT author_id, COUNT(*) AS published_posts
                FROM posts
                WHERE published = 1
                GROUP BY author_id
            ) p ON p.author_id = u.id
            WHERE
                ? = '' OR
                u.username LIKE ? ESCAPE '\\' OR
                u.display_name LIKE ? ESCAPE '\\'
            ORDER BY COALESCE(u.display_name, u.username) COLLATE NOCASE ASC
            LIMIT 200
        `).all(q, like, like);

        res.render('authors', { authors, q, title: 'Authors' });
    } catch (err) {
        console.error(err);
        res.status(500).send('Authors Error');
    }
});

/* GET Author Landing Page */
router.get('/u/:username', (req, res) => {
    try {
        const author = db.prepare('SELECT * FROM users WHERE username = ?').get(req.params.username);
        if (!author) return res.status(404).render('error', { message: 'Author not found' });

        const booksQuery = req.isAuthenticated()
            ? `SELECT * FROM books WHERE author_id = ? ORDER BY created_at DESC`
            : `SELECT * FROM books WHERE author_id = ? AND published = 1 ORDER BY created_at DESC`;
        const books = db.prepare(booksQuery).all(author.id);

        const collections = db.prepare(`
            SELECT * FROM book_collections
            WHERE author_id = ?
            ORDER BY created_at DESC
        `).all(author.id);

        const grouped = groupBooksForProfile(books, collections);

        const posts = db.prepare(`
            SELECT * FROM posts
            WHERE author_id = ? AND published = 1
            ORDER BY created_at DESC
        `).all(author.id);

        const projectRows = db.prepare(`
            SELECT id, title, slug, summary, tech_tags, repo_url, demo_url, created_at
            FROM projects
            WHERE author_id = ? AND published = 1
            ORDER BY created_at DESC
        `).all(author.id);

        const projects = projectRows.map((p) => ({
            ...p,
            tags: parseTechTagsJson(p.tech_tags)
        }));

        res.render('author_public', {
            author: author,
            bookCollections: grouped.collections,
            essays: grouped.essays,
            standaloneBooks: grouped.standaloneBooks,
            totalPublishedBooks: grouped.totalPublished,
            posts: posts,
            projects: projects,
            links: parseLinksJson(author.links_json),
            profileMsg: req.query.msg || null,
            profileError: req.query.error || null,
            title: (author.display_name && author.display_name.trim()) ? author.display_name : author.username
        });
    } catch (err) {
        console.error(err);
        res.status(500).send('Author Page Error');
    }
});

/* GET Collection detail (public) */
router.get('/u/:username/collections/:slug', (req, res) => {
    try {
        const author = db.prepare('SELECT * FROM users WHERE username = ?').get(req.params.username);
        if (!author) return res.status(404).render('error', { message: 'Author not found' });

        const collection = db.prepare(`
            SELECT * FROM book_collections
            WHERE author_id = ? AND slug = ?
        `).get(author.id, req.params.slug);

        if (!collection) return res.status(404).render('error', { message: 'Collection not found' });

        const members = db.prepare(`
            SELECT * FROM books
            WHERE author_id = ? AND collection_id = ? AND published = 1
            ORDER BY position_in_collection ASC
        `).all(author.id, collection.id);

        if (members.length === 0) {
            return res.status(404).render('error', { message: 'Collection not found' });
        }

        const coverPath = collection.cover_path || members.find((b) => b.cover_path)?.cover_path || null;
        const membersWithLabels = members.map((book, index) => ({
            ...book,
            partLabel: partLabel(collection.kind, index, members.length)
        }));

        res.render('portfolio/collection', {
            author,
            collection: { ...collection, coverPath },
            members: membersWithLabels,
            title: collection.title
        });
    } catch (err) {
        console.error(err);
        res.status(500).send('Collection Error');
    }
});

module.exports = router;

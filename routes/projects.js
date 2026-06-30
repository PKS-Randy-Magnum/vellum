const express = require('express');
const db = require('../db');
const { verifyCsrf } = require('../middleware/security');
const { render: renderMd } = require('../lib/mini_markdown');
const {
    parseTechTagsJson,
    parseTechTagsPlainText,
    techTagsToText
} = require('../lib/project_tags');

const router = express.Router();

function ensureAuthenticated(req, res, next) {
    if (req.isAuthenticated()) return next();
    res.redirect('/auth/login');
}

function slugify(text) {
    return text.toString().toLowerCase()
        .replace(/\s+/g, '-')
        .replace(/[^\w\-]+/g, '')
        .replace(/\-\-+/g, '-')
        .replace(/^-+|-+$/g, '')
        .trim();
}

function normalizeOptionalUrl(v) {
    if (typeof v !== 'string') return null;
    const s = v.trim();
    if (!s) return null;
    try {
        const u = new URL(s);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
        return u.toString();
    } catch {
        return null;
    }
}

// --- PUBLIC ---

router.get('/u/:username/projects/:slug', (req, res) => {
    try {
        const author = db.prepare('SELECT * FROM users WHERE username = ?').get(req.params.username);
        if (!author) return res.status(404).render('error', { message: 'Author not found' });

        const project = db.prepare(`
            SELECT * FROM projects
            WHERE author_id = ? AND slug = ? AND published = 1
        `).get(author.id, req.params.slug);

        if (!project) return res.status(404).render('error', { message: 'Project not found' });

        res.render('portfolio/project', {
            author,
            project,
            contentHtml: renderMd(project.content_md || ''),
            tags: parseTechTagsJson(project.tech_tags),
            title: project.title
        });
    } catch (err) {
        console.error(err);
        res.status(500).send('Project Error');
    }
});

// --- AUTHOR ---

router.get('/author/projects', ensureAuthenticated, (req, res) => {
    const projects = db.prepare(`
        SELECT * FROM projects WHERE author_id = ? ORDER BY created_at DESC
    `).all(req.user.id);
    res.render('author/projects', {
        projects,
        user: req.user,
        title: 'Manage Projects',
        error: null
    });
});

router.get('/author/projects/new', ensureAuthenticated, (req, res) => {
    res.render('author/project_edit', {
        project: null,
        tagsText: '',
        user: req.user,
        title: 'New Project',
        error: null
    });
});

router.post('/author/projects/new', ensureAuthenticated, verifyCsrf, (req, res) => {
    try {
        const { title, summary, content_md, tech_tags_text, repo_url, demo_url, published } = req.body;
        const baseSlug = slugify(title) || 'project';
        const slug = `${baseSlug}-${Date.now()}`;

        db.prepare(`
            INSERT INTO projects (
                author_id, title, slug, summary, content_md,
                repo_url, demo_url, tech_tags, published
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            req.user.id,
            title,
            slug,
            typeof summary === 'string' ? summary.trim() : '',
            typeof content_md === 'string' ? content_md : '',
            normalizeOptionalUrl(repo_url),
            normalizeOptionalUrl(demo_url),
            parseTechTagsPlainText(tech_tags_text || ''),
            published ? 1 : 0
        );
        res.redirect('/author/projects');
    } catch (err) {
        console.error(err);
        res.render('author/project_edit', {
            project: null,
            tagsText: req.body.tech_tags_text || '',
            user: req.user,
            title: 'New Project',
            error: err.message
        });
    }
});

router.get('/author/projects/edit/:id', ensureAuthenticated, (req, res) => {
    const project = db.prepare(
        'SELECT * FROM projects WHERE id = ? AND author_id = ?'
    ).get(req.params.id, req.user.id);
    if (!project) return res.redirect('/author/projects');
    res.render('author/project_edit', {
        project,
        tagsText: techTagsToText(project.tech_tags),
        user: req.user,
        title: 'Edit Project',
        error: null
    });
});

router.post('/author/projects/edit/:id', ensureAuthenticated, verifyCsrf, (req, res) => {
    try {
        const { title, summary, content_md, tech_tags_text, repo_url, demo_url, published } = req.body;
        db.prepare(`
            UPDATE projects SET
                title = ?,
                summary = ?,
                content_md = ?,
                repo_url = ?,
                demo_url = ?,
                tech_tags = ?,
                published = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND author_id = ?
        `).run(
            title,
            typeof summary === 'string' ? summary.trim() : '',
            typeof content_md === 'string' ? content_md : '',
            normalizeOptionalUrl(repo_url),
            normalizeOptionalUrl(demo_url),
            parseTechTagsPlainText(tech_tags_text || ''),
            published ? 1 : 0,
            req.params.id,
            req.user.id
        );
        res.redirect('/author/projects');
    } catch (err) {
        console.error(err);
        const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
        res.render('author/project_edit', {
            project,
            tagsText: req.body.tech_tags_text || '',
            user: req.user,
            title: 'Edit Project',
            error: err.message
        });
    }
});

router.post('/author/projects/delete/:id', ensureAuthenticated, verifyCsrf, (req, res) => {
    try {
        db.prepare('DELETE FROM projects WHERE id = ? AND author_id = ?').run(
            req.params.id, req.user.id
        );
    } catch (err) {
        console.error(err);
    }
    res.redirect('/author/projects');
});

router.post('/author/projects/toggle/:id', ensureAuthenticated, verifyCsrf, (req, res) => {
    try {
        const project = db.prepare(
            'SELECT * FROM projects WHERE id = ? AND author_id = ?'
        ).get(req.params.id, req.user.id);
        if (project) {
            db.prepare('UPDATE projects SET published = ? WHERE id = ?').run(
                project.published ? 0 : 1, project.id
            );
        }
    } catch (err) {
        console.error(err);
    }
    res.redirect('/author/projects');
});

module.exports = router;

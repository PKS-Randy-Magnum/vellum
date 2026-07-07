const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const db = require('../db');
const router = express.Router();
const { verifyCsrf } = require('../middleware/security');
const { PROFILES_DIR } = require('../config/paths');
const { getPublicBaseUrl, buildPeerId } = require('../lib/instance');
const { isAdmin } = require('../lib/roles');
const { verifyPassword, setUserPassword } = require('../lib/passwords');
const { loadPeerDraftLibrary } = require('../lib/peer_books');

function normalizeOptionalString(v) {
    if (typeof v !== 'string') return null;
    const s = v.trim();
    return s.length ? s : null;
}

function normalizeOptionalUrl(v) {
    const s = normalizeOptionalString(v);
    if (!s) return null;
    try {
        const u = new URL(s);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
        return u.toString();
    } catch {
        return null;
    }
}

/**
 * Parse plaintext links. Each non-blank line is one of:
 *   Label | https://example.com
 *   Label - https://example.com
 *   https://example.com           (label derived from hostname)
 */
function parseLinksPlainText(raw) {
    if (typeof raw !== 'string') return null;
    const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (!lines.length) return null;

    const out = [];
    for (const line of lines.slice(0, 12)) {
        let label = '';
        let url = '';

        const sep = line.match(/^(.+?)\s*[|\-–—]\s*(https?:\/\/\S+)$/i);
        if (sep) {
            label = sep[1].trim();
            url = sep[2].trim();
        } else if (/^https?:\/\//i.test(line)) {
            url = line.trim();
            try { label = new URL(url).hostname.replace(/^www\./, ''); } catch { label = 'Link'; }
        } else {
            continue;
        }

        try {
            const u = new URL(url);
            if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
            out.push({ label, url: u.toString() });
        } catch { continue; }
    }

    if (!out.length) return null;
    return JSON.stringify(out);
}

/** Convert stored JSON back to the plaintext editor format. */
function linksJsonToText(raw) {
    if (!raw) return '';
    try {
        const arr = JSON.parse(raw);
        if (!Array.isArray(arr)) return '';
        return arr
            .filter(x => x && typeof x === 'object' && x.label && x.url)
            .map(x => `${x.label} | ${x.url}`)
            .join('\n');
    } catch { return ''; }
}

const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, PROFILES_DIR);
    },
    filename: function (req, file, cb) {
        const ext = path.extname(file.originalname).toLowerCase();
        if (file.fieldname === 'resumefile') {
            cb(null, `resume-user-${req.user.id}-${Date.now()}${ext}`);
        } else {
            cb(null, `user-${req.user.id}-${Date.now()}${ext}`);
        }
    }
});

const upload = multer({
    storage,
    limits: { fileSize: 15 * 1024 * 1024 },
    fileFilter: function (req, file, cb) {
        const ext = path.extname(file.originalname).toLowerCase();
        if (file.fieldname === 'avatarfile') {
            if (!['.jpg', '.jpeg', '.png'].includes(ext)) {
                return cb(new Error('Avatar must be JPG or PNG.'));
            }
        } else if (file.fieldname === 'resumefile') {
            if (ext !== '.pdf') return cb(new Error('Resume must be a PDF.'));
        }
        cb(null, true);
    }
});

function ensureAuthenticated(req, res, next) {
    if (req.isAuthenticated()) { return next(); }
    res.redirect('/auth/login');
}

/* GET Settings Page */
router.get('/', ensureAuthenticated, (req, res) => {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    const userIsAdmin = isAdmin(req.user);
    const peerRelationships = userIsAdmin ? db.prepare(`
        SELECT * FROM peer_relationships
        WHERE local_user_id = ?
        ORDER BY created_at DESC
    `).all(req.user.id) : [];

    res.render('author/settings', {
        user,
        linksText: linksJsonToText(user.links_json),
        peerRelationships,
        isAdmin: userIsAdmin,
        publicBaseUrl: getPublicBaseUrl(),
        peerId: userIsAdmin ? buildPeerId(user.username) : null,
        message: req.query.saved === '1' ? 'Profile updated successfully.' : null,
        passwordMsg: req.query.password_changed === '1' ? 'Password updated successfully.' : null,
        peerMsg: req.query.peer_msg || null,
        peerError: req.query.peer_error || null,
        error: req.query.error ? String(req.query.error).replace(/\+/g, ' ') : null
    });
});

/* POST Update Profile */
router.post('/update', ensureAuthenticated, upload.fields([
    { name: 'avatarfile', maxCount: 1 },
    { name: 'resumefile', maxCount: 1 }
]), verifyCsrf, (req, res) => {
    try {
        const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);

        let newAvatar = user.avatar_path;
        if (req.files && req.files.avatarfile) {
            if (user.avatar_path) {
                try { fs.unlinkSync(path.join(PROFILES_DIR, user.avatar_path)); } catch (e) {}
            }
            newAvatar = req.files.avatarfile[0].filename;
        }

        let newResume = user.resume_path;
        if (req.files && req.files.resumefile) {
            if (user.resume_path) {
                try { fs.unlinkSync(path.join(PROFILES_DIR, user.resume_path)); } catch (e) {}
            }
            newResume = req.files.resumefile[0].filename;
        }

        const bio = typeof req.body.bio === 'string' ? req.body.bio : '';
        const displayName = normalizeOptionalString(req.body.display_name);
        const headline = normalizeOptionalString(req.body.headline);
        const websiteUrl = normalizeOptionalUrl(req.body.website_url);
        const location = normalizeOptionalString(req.body.location);
        const linksJson = parseLinksPlainText(req.body.links_text || '');

        db.prepare(`
            UPDATE users
            SET bio = ?,
                avatar_path = ?,
                resume_path = ?,
                display_name = ?,
                headline = ?,
                website_url = ?,
                location = ?,
                links_json = ?
            WHERE id = ?
        `).run(bio, newAvatar, newResume, displayName, headline, websiteUrl, location, linksJson, user.id);

        // POST-redirect-GET: avoids stale CSRF in nav after req.login() session regenerate.
        res.redirect('/settings?saved=1');
    } catch (err) {
        console.error(err);
        const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
        res.render('author/settings', {
            user,
            linksText: linksJsonToText(user.links_json),
            peerRelationships: isAdmin(req.user) ? db.prepare(`
                SELECT * FROM peer_relationships WHERE local_user_id = ? ORDER BY created_at DESC
            `).all(user.id) : [],
            isAdmin: isAdmin(req.user),
            publicBaseUrl: getPublicBaseUrl(),
            peerId: isAdmin(req.user) ? buildPeerId(user.username) : null,
            message: null,
            passwordMsg: null,
            peerMsg: null,
            peerError: null,
            error: err.message || 'Error updating profile.'
        });
    }
});

router.post('/password', ensureAuthenticated, verifyCsrf, (req, res) => {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    const current = req.body.current_password || '';
    const next = req.body.new_password || '';
    const confirm = req.body.confirm_password || '';

    if (!verifyPassword(current, user.password_hash)) {
        return res.redirect('/settings?error=Current+password+is+incorrect');
    }
    if (next !== confirm) {
        return res.redirect('/settings?error=New+passwords+do+not+match');
    }

    const result = setUserPassword(user.id, next);
    if (!result.ok) {
        return res.redirect(`/settings?error=${encodeURIComponent(result.error)}`);
    }

    res.redirect('/settings?password_changed=1');
});

router.get('/peers/library/:relId', ensureAuthenticated, async (req, res) => {
    if (!isAdmin(req.user)) {
        return res.redirect('/settings?error=Admin+only');
    }

    const relId = parseInt(req.params.relId, 10);
    if (!Number.isFinite(relId)) {
        return res.redirect('/settings?peer_error=Invalid+peer');
    }

    try {
        const result = await loadPeerDraftLibrary(req.user.id, req.user.username, relId);
        if (!result.ok) {
            return res.redirect(`/settings?peer_error=${encodeURIComponent(result.error)}`);
        }

        res.render('author/peer_library', {
            rel: result.rel,
            peerOrigin: result.peerOrigin,
            books: result.books,
            error: null,
        });
    } catch (err) {
        console.error(err);
        res.redirect(`/settings?peer_error=${encodeURIComponent(err.message || 'Failed to load peer library')}`);
    }
});

module.exports = router;

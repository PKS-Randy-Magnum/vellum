const express = require('express');
const passport = require('passport');
const LocalStrategy = require('passport-local').Strategy;
const bcrypt = require('bcryptjs');
const db = require('../db');
const { verifyCsrf } = require('../middleware/security');

const router = express.Router();

function safeReturnTo(raw) {
    if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//')) {
        return '/archive';
    }
    return raw;
}

// --- Passport Configuration ---
passport.use(new LocalStrategy(function verify(username, password, cb) {
  try {
    const row = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    if (!row) { return cb(null, false, { message: 'Incorrect username or password.' }); }

    if (!bcrypt.compareSync(password, row.password_hash)) {
      return cb(null, false, { message: 'Incorrect username or password.' });
    }

    return cb(null, row);
  } catch (err) { return cb(err); }
}));

passport.serializeUser((user, cb) => {
  process.nextTick(() => cb(null, { id: user.id, username: user.username, role: user.role }));
});

passport.deserializeUser((user, cb) => {
  process.nextTick(() => cb(null, user));
});

// --- Routes ---

router.get('/login', (req, res) => {
  res.render('auth/login');
});

router.post('/login', verifyCsrf, passport.authenticate('local', {
  successRedirect: '/archive', 
  failureRedirect: '/auth/login'
}));

router.post('/logout', verifyCsrf, (req, res, next) => {
  req.logout((err) => {
    if (err) { return next(err); }
    res.redirect('/'); 
  });
});

router.get('/terms', (req, res) => {
  res.render('auth/terms', {
    returnTo: safeReturnTo(req.query.returnTo || '/auth/register'),
    error: null,
  });
});

router.post('/terms', verifyCsrf, (req, res) => {
  if (!req.body.agree) {
    return res.render('auth/terms', {
      returnTo: safeReturnTo(req.body.returnTo || '/auth/register'),
      error: 'You must accept the terms to continue.',
    });
  }

  const returnTo = safeReturnTo(req.body.returnTo || '/auth/register');

  if (req.isAuthenticated()) {
    db.prepare('UPDATE users SET terms_accepted_at = CURRENT_TIMESTAMP WHERE id = ?').run(req.user.id);
    return res.redirect(returnTo);
  }

  req.session.termsAcceptedAt = Date.now();
  res.redirect(returnTo);
});

router.get('/register', (req, res) => {
  if (!req.session.termsAcceptedAt) {
    return res.redirect('/auth/terms?returnTo=/auth/register');
  }
  res.render('auth/register');
});

router.post('/register', verifyCsrf, (req, res) => {
    if (!req.session.termsAcceptedAt) {
        return res.redirect('/auth/terms?returnTo=/auth/register');
    }

    const { username, password, token } = req.body;
    
    try {
        const tokenRow = db.prepare('SELECT * FROM invite_tokens WHERE token = ? AND used = 0').get(token);
        
        if (!tokenRow) {
             return res.render('auth/register', { error: "Invalid or expired invitation token." });
        }

        const salt = bcrypt.genSaltSync(10);
        const hash = bcrypt.hashSync(password, salt);
        
        const insert = db.prepare(`
            INSERT INTO users (username, password_hash, role, terms_accepted_at)
            VALUES (?, ?, ?, CURRENT_TIMESTAMP)
        `);
        insert.run(username, hash, 'member');

        db.prepare('UPDATE invite_tokens SET used = 1 WHERE token = ?').run(token);
        delete req.session.termsAcceptedAt;

        res.redirect('/auth/login');
    } catch (err) {
        console.error(err);
        res.render('auth/register', { error: "Username already taken or system error." });
    }
});

module.exports = router;

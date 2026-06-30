const express = require('express');
const passport = require('passport');
const LocalStrategy = require('passport-local').Strategy;
const bcrypt = require('bcryptjs');
const db = require('../db');
const { verifyCsrf } = require('../middleware/security');

const router = express.Router();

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

router.get('/register', (req, res) => {
  res.render('auth/register');
});

// UPDATED REGISTER LOGIC
router.post('/register', verifyCsrf, (req, res) => {
    const { username, password, token } = req.body;
    
    try {
        // 1. Check Token
        const tokenRow = db.prepare('SELECT * FROM invite_tokens WHERE token = ? AND used = 0').get(token);
        
        if (!tokenRow) {
             return res.render('auth/register', { error: "Invalid or expired invitation token." });
        }

        // 2. Create User
        const salt = bcrypt.genSaltSync(10);
        const hash = bcrypt.hashSync(password, salt);
        
        const insert = db.prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)');
        insert.run(username, hash, 'member');

        // 3. Burn the Token (One-time use)
        db.prepare('UPDATE invite_tokens SET used = 1 WHERE token = ?').run(token);

        res.redirect('/auth/login');
    } catch (err) {
        console.error(err);
        res.render('auth/register', { error: "Username already taken or system error." });
    }
});

module.exports = router;

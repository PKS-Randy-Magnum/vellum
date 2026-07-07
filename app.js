require('dotenv').config();
const express = require('express');
const session = require('express-session');
const SQLiteStore = require('connect-sqlite3')(session);
const passport = require('passport');
const path = require('path');
const paths = require('./config/paths');
const { ensureCsrfToken, createRateLimiter } = require('./middleware/security');
const { isAdmin } = require('./lib/roles');
const { requireTermsAccepted } = require('./middleware/require_terms');
const { countUnread } = require('./lib/messages');
const app = express();

app.set('view engine', 'ejs');
app.use(express.static('public'));
app.use('/vendor/epubjs', express.static(path.join(__dirname, 'node_modules/epubjs/dist')));
app.use('/vendor/jszip', express.static(path.join(__dirname, 'node_modules/jszip/dist')));

app.use('/covers', express.static(paths.COVERS_DIR));
app.use('/profiles', express.static(paths.PROFILES_DIR));

app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Session store lives next to the main DB so weekly backups capture both.
app.use(session({
    store: new SQLiteStore({
        db: paths.SESSIONS_FILE,
        dir: paths.DB_DIR
    }),
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 30 * 24 * 60 * 60 * 1000 } // 30 Days
}));

app.use(passport.authenticate('session'));
app.use(requireTermsAccepted);

// Gated book EPUBs — must be after session/passport (access checks need req.user).
app.use('/uploads', require('./routes/uploads'));

// --- 4. Global Variables ---
// Makes 'user' available to all HTML templates (for the Navbar)
app.use((req, res, next) => {
    res.locals.user = req.user;
    res.locals.isAdmin = req.user ? isAdmin(req.user) : false;
    res.locals.page = req.path.split('/')[1] || 'welcome';
    res.locals.path = req.path;
    res.locals.unreadMessageCount = req.user
        ? countUnread(req.user.id, isAdmin(req.user))
        : 0;
    next();
});

// --- 4b. CSRF token for HTML forms ---
app.use(ensureCsrfToken);

// --- 4c. Rate limiting (lightweight) ---
const authLimiter = createRateLimiter({ windowMs: 60_000, max: 20 });
app.use('/auth/login', authLimiter);
app.use('/auth/register', authLimiter);

// --- 5. Routes ---
// We will create these files in the NEXT step.
// The app will not start until these exist.
app.use('/', require('./routes/index'));          // Public Library
app.use('/archive', require('./routes/archive')); // Member Archive
app.use('/auth', require('./routes/auth'));       // Login/Register
app.use('/author', require('./routes/author'));   // Dashboard
app.use('/settings', require('./routes/settings')); // Settings & Profile
app.use('/admin', require('./routes/admin'));
app.use('/collaborators', require('./routes/collaborators'));
app.use('/', require('./routes/peers'));
app.use('/read', require('./routes/read'));       // Reader
app.use('/', require('./routes/blog'));
app.use('/', require('./routes/projects'));

// --- 6. Start Server ---
const UPSTREAM_REPO = 'https://github.com/PKS-Randy-Magnum/vellum';
const UPSTREAM_AUTHOR = 'https://github.com/PKS-Randy-Magnum';

app.listen(3000, () => {
    console.log('Vellum Server Online: Port 3000');
    console.log(`Open source (AGPL-3.0): ${UPSTREAM_REPO}`);
    console.log(`Created by PKS-Randy-Magnum — please credit the author when you use or deploy Vellum. (${UPSTREAM_AUTHOR})`);
});

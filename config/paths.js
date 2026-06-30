'use strict';

const path = require('path');

// Single source of truth for where persistent data lives.
// Override with VELLUM_DATA_DIR in /opt/vellum/.env if you ever move it again.
const DATA_DIR = process.env.VELLUM_DATA_DIR || '/var/lib/vellum';

module.exports = {
    DATA_DIR,
    DB_DIR:        path.join(DATA_DIR, 'db'),
    DB_FILE:       path.join(DATA_DIR, 'db', 'vellum.db'),
    SESSIONS_FILE: 'sessions.db', // connect-sqlite3 takes filename + dir separately
    UPLOADS_DIR:   path.join(DATA_DIR, 'uploads'),
    COVERS_DIR:    path.join(DATA_DIR, 'covers'),
    PROFILES_DIR:  path.join(DATA_DIR, 'profiles'),
    BACKUPS_DIR:   path.join(DATA_DIR, 'backups'),
};

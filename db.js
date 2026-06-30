const Database = require('better-sqlite3');
const { DB_FILE } = require('./config/paths');

const db = new Database(DB_FILE);

// Crucial for performance with multiple users.
db.pragma('journal_mode = WAL');

module.exports = db;

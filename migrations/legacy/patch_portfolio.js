const db = require('./db');

console.log('Applying Phase 5 portfolio patch...');

// --- BOOKS TABLE: new columns ---
try { db.exec(`ALTER TABLE books ADD COLUMN contentmd TEXT`); console.log('Added contentmd to books.'); }
catch (e) { console.log('- contentmd already exists.'); }

try { db.exec(`ALTER TABLE books ADD COLUMN sourcetype TEXT`); console.log('Added sourcetype to books.'); }
catch (e) { console.log('- sourcetype already exists.'); }

try { db.exec(`ALTER TABLE books ADD COLUMN lastcompiled DATETIME`); console.log('Added lastcompiled to books.'); }
catch (e) { console.log('- lastcompiled already exists.'); }

// --- POSTS TABLE ---
try {
  db.exec(`CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    authorid INTEGER,
    title TEXT,
    slug TEXT UNIQUE,
    contentmd TEXT,
    published INTEGER DEFAULT 0,
    createdat DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(authorid) REFERENCES users(id)
  )`);
  console.log('Created posts table.');
} catch (e) { console.log('- posts table error:', e.message); }

// --- PHOTOS TABLE ---
try {
  db.exec(`CREATE TABLE IF NOT EXISTS photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    authorid INTEGER,
    filename TEXT,
    caption TEXT,
    albumid INTEGER,
    createdat DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(authorid) REFERENCES users(id)
  )`);
  console.log('Created photos table.');
} catch (e) { console.log('- photos table error:', e.message); }

console.log('Phase 5 patch complete.');

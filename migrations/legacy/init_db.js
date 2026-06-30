const Database = require('better-sqlite3');
// Connect to the persistent SSD storage
const db = new Database('/mnt/data/db/vellum.db');

console.log("Connected to Vellum Database.");

db.exec(`
    -- 1. USERS TABLE
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE,
        password_hash TEXT,
        bio TEXT,
        role TEXT DEFAULT 'author',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- 2. BOOKS TABLE
    CREATE TABLE IF NOT EXISTS books (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        author_id INTEGER,
        title TEXT,
        description TEXT,
        filepath TEXT,
        cover_path TEXT,
        is_published INTEGER DEFAULT 0, -- 0 = Private, 1 = Public
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(author_id) REFERENCES users(id)
    );

    -- 3. COMMENTS TABLE
    CREATE TABLE IF NOT EXISTS comments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        book_id INTEGER,
        user_id INTEGER,
        cfi_range TEXT,
        content TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(book_id) REFERENCES books(id),
        FOREIGN KEY(user_id) REFERENCES users(id)
    );
    
    -- 4. SESSIONS TABLE
    CREATE TABLE IF NOT EXISTS sessions (
        sid TEXT PRIMARY KEY,
        sess JSON,
        expired DATETIME
    );

    -- 5. INVITE TOKENS TABLE
        CREATE TABLE IF NOT EXISTS invite_tokens (
            token TEXT PRIMARY KEY,
            used INTEGER DEFAULT 0, -- 0 = Unused, 1 = Used
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
`);

console.log("Vellum Database Schema Initialized Successfully.");

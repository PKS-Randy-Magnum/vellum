const db = require('./db');

console.log("Applying Master Database Patch...");

// 1. Add Photo Path
try {
    db.exec("ALTER TABLE users ADD COLUMN photo_path TEXT;");
    console.log("✔ Added 'photo_path' to users.");
} catch (err) { console.log("- 'photo_path' already exists."); }

// 2. Add Display Name
try {
    db.exec("ALTER TABLE users ADD COLUMN display_name TEXT;");
    console.log("✔ Added 'display_name' to users.");
} catch (err) { console.log("- 'display_name' already exists."); }

// 3. Add Parent ID (for Nested Comments)
try {
    db.exec("ALTER TABLE comments ADD COLUMN parent_id INTEGER DEFAULT NULL;");
    console.log("✔ Added 'parent_id' to comments.");
} catch (err) { console.log("- 'parent_id' already exists."); }

console.log("Database patch complete.");

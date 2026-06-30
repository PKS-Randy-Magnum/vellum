const db = require('./db');
try {
    // 0 = Private (Draft), 1 = Published (Public)
    db.exec("ALTER TABLE books ADD COLUMN published INTEGER DEFAULT 0;");
    console.log("✔ Added 'published' column. All books are now Private by default.");
} catch (err) {
    console.log("• 'published' column already exists.");
}

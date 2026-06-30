const db = require('./db');
try {
    db.exec("ALTER TABLE comments ADD COLUMN quote TEXT;");
    console.log("✔ Added 'quote' column to comments table.");
} catch (err) {
    console.log("• 'quote' column already exists.");
}

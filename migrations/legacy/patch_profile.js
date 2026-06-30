const db = require('./db');
try {
    db.exec("ALTER TABLE users ADD COLUMN bio TEXT;");
    console.log("✔ Added 'bio' column.");
} catch (err) { console.log("• 'bio' already exists."); }

try {
    db.exec("ALTER TABLE users ADD COLUMN avatar_path TEXT;");
    console.log("✔ Added 'avatar_path' column.");
} catch (err) { console.log("• 'avatar_path' already exists."); }

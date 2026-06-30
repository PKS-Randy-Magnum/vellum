const db = require('./db');
console.log("Applying consolidation patch...");

try {
  db.exec(`UPDATE books SET published = 1 WHERE is_published = 1 AND published = 0;`);
  console.log("✔ Merged is_published values into published.");
} catch (err) {
  console.log("• Merge step failed:", err.message);
}

const version = db.prepare("SELECT sqlite_version() as v").get();
console.log(`SQLite version: ${version.v}`);

const [major, minor] = version.v.split('.').map(Number);
if (major > 3 || (major === 3 && minor >= 35)) {
  try {
    db.exec("ALTER TABLE books DROP COLUMN is_published;");
    console.log("✔ Dropped legacy is_published column.");
  } catch (err) {
    console.log("• Could not drop column:", err.message);
  }
} else {
  console.log("⚠ SQLite too old to DROP COLUMN — is_published left in place, safe to ignore.");
}
console.log("Consolidation patch complete.");

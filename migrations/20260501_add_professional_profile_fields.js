const db = require('../db');

function addColumn(sql, label) {
  try {
    db.exec(sql);
    console.log(`✔ ${label}`);
  } catch (err) {
    console.log(`- ${label} (skipped: ${err.message})`);
  }
}

console.log('Vellum migration: add professional profile fields (2026-05-01)');

addColumn("ALTER TABLE users ADD COLUMN headline TEXT;", "users.headline");
addColumn("ALTER TABLE users ADD COLUMN website_url TEXT;", "users.website_url");
addColumn("ALTER TABLE users ADD COLUMN links_json TEXT;", "users.links_json");
addColumn("ALTER TABLE users ADD COLUMN location TEXT;", "users.location");
addColumn("ALTER TABLE users ADD COLUMN cv_highlights_md TEXT;", "users.cv_highlights_md");

console.log('Done.');


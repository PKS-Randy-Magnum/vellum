const db = require('../db');

function hasColumn(table, col) {
  const cols = db.pragma(`table_info(${table})`).map((c) => c.name);
  return cols.includes(col);
}

function dropColumn(table, col) {
  if (!hasColumn(table, col)) {
    console.log(`- ${table}.${col} does not exist`);
    return;
  }
  try {
    db.exec(`ALTER TABLE ${table} DROP COLUMN ${col};`);
    console.log(`✔ Dropped ${table}.${col}`);
  } catch (err) {
    console.log(`• Could not drop ${table}.${col}: ${err.message}`);
  }
}

console.log('Vellum migration: drop unused columns (2026-04-30)');
console.log('SQLite version:', db.prepare('select sqlite_version() v').get().v);

// users
dropColumn('users', 'contact_info');

// books (legacy/unused)
dropColumn('books', 'content_type');
dropColumn('books', 'metadata');
dropColumn('books', 'collection_id');
dropColumn('books', 'order_in_collection');
dropColumn('books', 'contentmd');
dropColumn('books', 'sourcetype');
dropColumn('books', 'lastcompiled');

console.log('Done.');


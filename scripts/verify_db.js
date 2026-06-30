const db = require('./db');

console.log("Checking Database Structure...\n");

// Check USERS table
console.log("--- USERS TABLE COLUMNS ---");
const userCols = db.pragma('table_info(users)');
userCols.forEach(col => console.log(`- ${col.name} (${col.type})`));

// Check COMMENTS table
console.log("\n--- COMMENTS TABLE COLUMNS ---");
const commentCols = db.pragma('table_info(comments)');
commentCols.forEach(col => console.log(`- ${col.name} (${col.type})`));

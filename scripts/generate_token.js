const crypto = require('crypto');
const db = require('./db');

// Generate a random 16-character hex token
const token = crypto.randomBytes(8).toString('hex');

try {
    const stmt = db.prepare('INSERT INTO invite_tokens (token) VALUES (?)');
    stmt.run(token);
    console.log('\nSUCCESS! New Invite Token Generated:');
    console.log('==========================================');
    console.log(token);
    console.log('==========================================\n');
} catch (err) {
    console.error('Error generating token:', err.message);
}

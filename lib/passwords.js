'use strict';

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('../db');

const MIN_PASSWORD_LENGTH = 8;

function hashPassword(plain) {
    const salt = bcrypt.genSaltSync(10);
    return bcrypt.hashSync(plain, salt);
}

function verifyPassword(plain, hash) {
    return bcrypt.compareSync(plain, hash);
}

function validatePasswordLength(plain) {
    return typeof plain === 'string' && plain.length >= MIN_PASSWORD_LENGTH;
}

function generateTemporaryPassword() {
    return crypto.randomBytes(9).toString('base64url');
}

function setUserPassword(userId, newPassword) {
    if (!validatePasswordLength(newPassword)) {
        return { ok: false, error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` };
    }
    const hash = hashPassword(newPassword);
    const info = db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, userId);
    if (info.changes === 0) {
        return { ok: false, error: 'User not found' };
    }
    return { ok: true };
}

module.exports = {
    MIN_PASSWORD_LENGTH,
    hashPassword,
    verifyPassword,
    validatePasswordLength,
    generateTemporaryPassword,
    setUserPassword,
};

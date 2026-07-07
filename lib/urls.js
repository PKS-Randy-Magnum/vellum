'use strict';

function normalizeOptionalString(v) {
    if (typeof v !== 'string') return null;
    const s = v.trim();
    return s.length ? s : null;
}

function normalizeOptionalUrl(v) {
    const s = normalizeOptionalString(v);
    if (!s) return null;
    try {
        const u = new URL(s);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
        return u.toString();
    } catch {
        return null;
    }
}

module.exports = {
    normalizeOptionalString,
    normalizeOptionalUrl,
};

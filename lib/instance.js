'use strict';

/**
 * Canonical public identity for this Vellum deployment.
 */
function getPublicBaseUrl() {
    const raw = process.env.PUBLIC_BASE_URL || '';
    const trimmed = raw.trim().replace(/\/+$/, '');
    return trimmed || null;
}

function getInstanceDisplayName() {
    const raw = process.env.INSTANCE_DISPLAY_NAME || '';
    const trimmed = raw.trim();
    return trimmed || 'Vellum';
}

/** Normalize user-supplied URL to origin only (scheme + host + port). */
function normalizePeerOrigin(input) {
    if (typeof input !== 'string' || !input.trim()) return null;
    let url = input.trim();
    if (!/^https?:\/\//i.test(url)) {
        url = `https://${url}`;
    }
    try {
        const u = new URL(url);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
        return u.origin;
    } catch {
        return null;
    }
}

function buildProfileUrl(username) {
    const base = getPublicBaseUrl();
    if (!base || !username) return null;
    return `${base}/u/${encodeURIComponent(username)}`;
}

function buildPeerId(username) {
    const base = getPublicBaseUrl();
    if (!base || !username) return null;
    return `${base}|${username}`;
}

module.exports = {
    getPublicBaseUrl,
    getInstanceDisplayName,
    normalizePeerOrigin,
    buildProfileUrl,
    buildPeerId,
};

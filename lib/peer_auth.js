'use strict';

const crypto = require('crypto');
const db = require('../db');
const { normalizePeerOrigin } = require('./instance');

const MAX_SKEW_MS = 5 * 60 * 1000;

function hashSecret(secret) {
    return crypto.createHash('sha256').update(secret, 'utf8').digest('hex');
}

function generateSecret() {
    return crypto.randomBytes(32).toString('hex');
}

function signPayload(secret, payload) {
    return crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
}

function buildSignatureBase(method, path, timestamp, body) {
    const bodyStr = body == null ? '' : (typeof body === 'string' ? body : JSON.stringify(body));
    return `${method.toUpperCase()}\n${path}\n${timestamp}\n${bodyStr}`;
}

function verifyPeerRequest(req, secret) {
    const origin = req.headers['x-vellum-origin'];
    const timestamp = req.headers['x-vellum-timestamp'];
    const signature = req.headers['x-vellum-signature'];

    if (!origin || !timestamp || !signature) return false;

    const ts = Number(timestamp);
    if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > MAX_SKEW_MS) return false;

    const normalized = normalizePeerOrigin(origin);
    if (!normalized || normalized !== normalizePeerOrigin(origin)) return false;

    const base = buildSignatureBase(
        req.method,
        req.originalUrl.split('?')[0],
        timestamp,
        req.rawBody || req.body
    );
    const expected = signPayload(secret, base);
    try {
        return crypto.timingSafeEqual(
            Buffer.from(signature, 'hex'),
            Buffer.from(expected, 'hex')
        );
    } catch {
        return false;
    }
}

function findActivePeerSecret(localUserId, peerOrigin, remoteUsername) {
    const origin = normalizePeerOrigin(peerOrigin);
    if (!origin) return null;

    const row = db.prepare(`
        SELECT secret_hash FROM peer_relationships
        WHERE local_user_id = ?
          AND peer_origin = ?
          AND remote_username = ?
          AND status = 'active'
          AND secret_hash IS NOT NULL
        LIMIT 1
    `).get(localUserId, origin, remoteUsername);

    return row ? row.secret_hash : null;
}

/** Verify inbound API call using stored secret hash (we store hash; sign with raw secret sent at activate). */
function verifyInboundApi(req, localUserId) {
    const origin = normalizePeerOrigin(req.headers['x-vellum-origin'] || '');
    const remoteUser = req.headers['x-vellum-username'];
    if (!origin || !remoteUser) return null;

    const rel = db.prepare(`
        SELECT id, secret_hash FROM peer_relationships
        WHERE local_user_id = ?
          AND peer_origin = ?
          AND remote_username = ?
          AND status = 'active'
          AND secret_hash IS NOT NULL
        LIMIT 1
    `).get(localUserId, origin, remoteUser);

    if (!rel) return null;

    const providedSecret = req.headers['x-vellum-token'];
    if (!providedSecret || typeof providedSecret !== 'string') return null;
    if (!rel.secret_hash) return null;

    try {
        const a = Buffer.from(providedSecret, 'utf8');
        const b = Buffer.from(rel.secret_hash, 'utf8');
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    } catch {
        return null;
    }

    if (!verifyPeerRequest(req, providedSecret)) return null;

    return { relationshipId: rel.id, origin, remoteUsername: remoteUser };
}

module.exports = {
    hashSecret,
    generateSecret,
    signPayload,
    buildSignatureBase,
    verifyPeerRequest,
    findActivePeerSecret,
    verifyInboundApi,
    normalizePeerOrigin,
};

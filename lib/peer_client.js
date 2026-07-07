'use strict';

const crypto = require('crypto');
const {
    generateSecret,
    signPayload,
    buildSignatureBase,
    normalizePeerOrigin
} = require('./peer_auth');
const { getPublicBaseUrl } = require('./instance');

async function postJson(url, body, headers = {}) {
    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body)
    });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = { raw: text }; }
    return { ok: res.ok, status: res.status, data };
}

function peerHeaders(origin, username, secret, method, path, body) {
    const timestamp = String(Date.now());
    const base = buildSignatureBase(method, path, timestamp, body);
    const signature = signPayload(secret, base);
    return {
        'X-Vellum-Origin': origin,
        'X-Vellum-Username': username,
        'X-Vellum-Token': secret,
        'X-Vellum-Timestamp': timestamp,
        'X-Vellum-Signature': signature
    };
}

async function sendPeerRequest({ targetOrigin, targetUsername, localUsername, localDisplayName, message }) {
    const origin = getPublicBaseUrl();
    if (!origin) throw new Error('PUBLIC_BASE_URL is not configured on this instance.');

    const url = `${targetOrigin}/api/peers/request`;
    const body = {
        target_username: targetUsername,
        requester_origin: origin,
        requester_username: localUsername,
        requester_display_name: localDisplayName || localUsername,
        message: message || null
    };

    return postJson(url, body);
}

async function notifyPeerActivated({ targetOrigin, targetUsername, localUsername, secret }) {
    const origin = getPublicBaseUrl();
    if (!origin) return { ok: false, status: 0, data: { error: 'No PUBLIC_BASE_URL' } };

    const path = '/api/peers/activate';
    const url = `${targetOrigin}${path}`;
    const body = {
        peer_origin: origin,
        peer_username: localUsername,
        remote_username: targetUsername,
        secret
    };
    const headers = peerHeaders(origin, localUsername, secret, 'POST', path, body);
    return postJson(url, body, headers);
}

async function fetchRemoteBookList({ peerOrigin, localUsername, secret }) {
    const origin = getPublicBaseUrl();
    if (!origin) {
        return { ok: false, status: 0, data: { error: 'PUBLIC_BASE_URL not configured' } };
    }

    const path = '/api/peers/books';
    const url = `${peerOrigin}${path}`;
    const headers = peerHeaders(origin, localUsername, secret, 'GET', path, '');

    const res = await fetch(url, { method: 'GET', headers });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = { raw: text }; }
    return { ok: res.ok, status: res.status, data };
}

async function fetchRemoteBook({ peerOrigin, localUsername, secret, bookId }) {
    const origin = getPublicBaseUrl();
    const path = `/api/peers/books/${bookId}`;
    const url = `${peerOrigin}${path}`;
    const headers = peerHeaders(origin, localUsername, secret, 'GET', path, '');

    const res = await fetch(url, { method: 'GET', headers });
    if (!res.ok) {
        const text = await res.text();
        throw new Error(`Remote book fetch failed (${res.status}): ${text.slice(0, 200)}`);
    }
    return res;
}

async function sendPeerMessageRemote({ targetOrigin, targetUsername, localUsername, secret, body }) {
    const origin = getPublicBaseUrl();
    if (!origin) return { ok: false, status: 0, data: { error: 'PUBLIC_BASE_URL not configured' } };

    const path = '/api/peers/messages';
    const url = `${targetOrigin}${path}`;
    const payload = {
        target_username: targetUsername,
        sender_origin: origin,
        sender_username: localUsername,
        body,
    };
    const headers = peerHeaders(origin, localUsername, secret, 'POST', path, payload);
    return postJson(url, payload, headers);
}

module.exports = {
    sendPeerRequest,
    notifyPeerActivated,
    fetchRemoteBookList,
    fetchRemoteBook,
    sendPeerMessageRemote,
    peerHeaders,
    generateSecret,
};

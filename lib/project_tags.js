'use strict';

function parseTechTagsJson(raw) {
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed
            .filter(t => typeof t === 'string')
            .map(t => t.trim())
            .filter(Boolean)
            .slice(0, 12);
    } catch {
        return [];
    }
}

/** Comma-separated input from forms → JSON string for DB. */
function parseTechTagsPlainText(raw) {
    if (typeof raw !== 'string') return null;
    const tags = raw.split(',')
        .map(t => t.trim())
        .filter(Boolean)
        .slice(0, 12);
    if (!tags.length) return null;
    return JSON.stringify(tags);
}

function techTagsToText(raw) {
    return parseTechTagsJson(raw).join(', ');
}

module.exports = {
    parseTechTagsJson,
    parseTechTagsPlainText,
    techTagsToText,
};

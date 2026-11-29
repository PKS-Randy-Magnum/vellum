const VALID_WORK_TYPES = ['novel', 'short_story', 'essay'];
const VALID_KINDS = ['series', 'anthology'];

function expectedWorkType(kind) {
    return kind === 'series' ? 'novel' : 'short_story';
}

function validateWorkType(workType) {
    if (!VALID_WORK_TYPES.includes(workType)) {
        return { ok: false, error: 'Work type must be Novel, Short story, or Essay.' };
    }
    return { ok: true };
}

function validateKind(kind) {
    if (!VALID_KINDS.includes(kind)) {
        return { ok: false, error: 'Collection kind must be Series or Anthology.' };
    }
    return { ok: true };
}

function validateBookCollectionAssignment(book, collection) {
    if (!collection) {
        return { ok: false, error: 'Collection not found.' };
    }
    const expected = expectedWorkType(collection.kind);
    if (book.work_type !== expected) {
        const label = collection.kind === 'series' ? 'novels' : 'short stories';
        return { ok: false, error: `A ${collection.kind} may only contain ${label}.` };
    }
    return { ok: true };
}

function parseMemberAssignments(body, eligibleBooks, collectionId) {
    const members = [];
    const usedPositions = new Set();
    const usedBookIds = new Set();

    for (const book of eligibleBooks) {
        const checked = body[`member_${book.id}`] === '1' || body[`member_${book.id}`] === 'on';
        if (!checked) continue;

        const posRaw = body[`position_${book.id}`];
        const position = parseInt(posRaw, 10);
        if (!Number.isInteger(position) || position < 1) {
            return { ok: false, error: `Invalid position for "${book.title}".` };
        }
        if (usedPositions.has(position)) {
            return { ok: false, error: 'Each position in a collection must be unique.' };
        }
        if (usedBookIds.has(book.id)) {
            return { ok: false, error: 'Duplicate book in collection.' };
        }

        usedPositions.add(position);
        usedBookIds.add(book.id);
        members.push({ bookId: book.id, position });
    }

    members.sort((a, b) => a.position - b.position);
    return { ok: true, members, collectionId };
}

function slugify(text) {
    return text.toString().toLowerCase()
        .replace(/\s+/g, '-')
        .replace(/[^\w\-]+/g, '')
        .replace(/\-\-+/g, '-')
        .replace(/^-+|-+$/g, '')
        .trim();
}

module.exports = {
    VALID_WORK_TYPES,
    VALID_KINDS,
    expectedWorkType,
    validateWorkType,
    validateKind,
    validateBookCollectionAssignment,
    parseMemberAssignments,
    slugify
};

/**
 * Group published books for public author profile display.
 */

function groupBooksForProfile(books, collections) {
    const essays = books.filter((b) => b.work_type === 'essay');
    const nonEssays = books.filter((b) => b.work_type !== 'essay');

    const booksByCollection = new Map();
    for (const book of nonEssays) {
        if (!book.collection_id) continue;
        if (!booksByCollection.has(book.collection_id)) {
            booksByCollection.set(book.collection_id, []);
        }
        booksByCollection.get(book.collection_id).push(book);
    }

    const profileCollections = [];
    for (const col of collections) {
        const members = (booksByCollection.get(col.id) || [])
            .sort((a, b) => (a.position_in_collection || 0) - (b.position_in_collection || 0));
        if (members.length === 0) continue;

        const coverPath = col.cover_path || members.find((b) => b.cover_path)?.cover_path || null;
        profileCollections.push({
            ...col,
            members,
            memberCount: members.length,
            coverPath
        });
    }

    const standaloneBooks = nonEssays.filter((b) => !b.collection_id);

    return {
        collections: profileCollections,
        standaloneBooks,
        essays,
        totalPublished: nonEssays.length
    };
}

function partLabel(kind, index, total) {
    const n = index + 1;
    if (kind === 'series') {
        return `Book ${n} of ${total}`;
    }
    return `Story ${n} of ${total}`;
}

module.exports = {
    groupBooksForProfile,
    partLabel
};

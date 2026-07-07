'use strict';

function getTipLinks(book) {
    if (!book || book.published !== 1) {
        return { paypal: null, venmo: null, hasAny: false };
    }
    const paypal = book.tip_paypal_url && String(book.tip_paypal_url).trim() ? book.tip_paypal_url.trim() : null;
    const venmo = book.tip_venmo_url && String(book.tip_venmo_url).trim() ? book.tip_venmo_url.trim() : null;
    return {
        paypal,
        venmo,
        hasAny: Boolean(paypal || venmo),
    };
}

module.exports = { getTipLinks };

const crypto = require('crypto');

function ensureCsrfToken(req, res, next) {
  if (!req.session) return next();
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  }
  res.locals.csrfToken = req.session.csrfToken;
  next();
}

function verifyCsrf(req, res, next) {
  const expected = req.session && req.session.csrfToken;
  const provided =
    (req.body && req.body._csrf) ||
    req.headers['x-csrf-token'] ||
    req.headers['csrf-token'];

  if (!expected) return res.status(403).send('CSRF token missing');
  if (typeof provided !== 'string' || provided !== expected) {
    return res.status(403).send('Invalid CSRF token');
  }
  next();
}

function createRateLimiter({ windowMs, max, keyFn } = {}) {
  const win = typeof windowMs === 'number' ? windowMs : 60_000;
  const limit = typeof max === 'number' ? max : 60;
  const key = typeof keyFn === 'function' ? keyFn : (req) => req.ip || 'unknown';

  const buckets = new Map(); // key -> { resetAt, count }

  return function rateLimit(req, res, next) {
    const now = Date.now();
    const k = key(req);
    const cur = buckets.get(k);
    if (!cur || now >= cur.resetAt) {
      buckets.set(k, { resetAt: now + win, count: 1 });
      return next();
    }
    cur.count += 1;
    if (cur.count > limit) {
      res.setHeader('Retry-After', Math.ceil((cur.resetAt - now) / 1000));
      return res.status(429).send('Too many requests');
    }
    next();
  };
}

module.exports = {
  ensureCsrfToken,
  verifyCsrf,
  createRateLimiter,
};


// Simple in-memory rate limiter — no external deps
// Single shared cleanup interval, keyed by (ip + windowMs)
const buckets = new Map();
let cleanupStarted = false;

function startCleanup() {
  if (cleanupStarted) return;
  cleanupStarted = true;
  setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
      if (now - bucket.start > bucket.windowMs) buckets.delete(key);
    }
  }, 30_000).unref();
}

function rateLimiter({ windowMs = 60_000, max = 20 } = {}) {
  startCleanup();

  return (req, res, next) => {
    const ip = req.ip || req.socket.remoteAddress;
    const key = `${ip}:${windowMs}:${max}`;
    const now = Date.now();
    let bucket = buckets.get(key);

    if (!bucket || now - bucket.start > windowMs) {
      bucket = { start: now, count: 0, windowMs };
      buckets.set(key, bucket);
    }

    bucket.count++;

    res.setHeader('X-RateLimit-Limit', max);
    res.setHeader('X-RateLimit-Remaining', Math.max(0, max - bucket.count));

    if (bucket.count > max) {
      return res.status(429).json({ error: 'Too many requests. Please slow down.' });
    }

    next();
  };
}

module.exports = rateLimiter;

/**
 * Sliding-window per-user rate limiter (e.g., 5 chat messages per 10 seconds).
 * In a multi-instance deployment, swap the Map for Redis sorted sets (ZREMRANGEBYSCORE/ZCARD/ZADD).
 */
function createSlidingWindowRateLimiter({ max, windowMs, keyFn }) {
  const buckets = new Map();

  // Periodic cleanup to avoid unbounded memory growth
  const cleanup = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, timestamps] of buckets.entries()) {
      const active = timestamps.filter((ts) => ts > cutoff);
      if (active.length === 0) buckets.delete(key);
      else buckets.set(key, active);
    }
  }, Math.max(windowMs * 2, 30000));
  if (cleanup.unref) cleanup.unref();

  return function rateLimitMiddleware(req, res, next) {
    const key = keyFn ? keyFn(req) : req.user?.id || req.ip || 'anon';
    const now = Date.now();
    const cutoff = now - windowMs;

    const existing = (buckets.get(key) || []).filter((ts) => ts > cutoff);
    if (existing.length >= max) {
      const oldest = existing[0];
      const retryAfterMs = Math.max(100, windowMs - (now - oldest));
      const retryAfterSec = Math.ceil(retryAfterMs / 1000);
      res.set('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: `Rate limit exceeded: maximum ${max} messages per ${Math.round(windowMs / 1000)} seconds`,
        retryAfter: retryAfterSec,
      });
    }

    existing.push(now);
    buckets.set(key, existing);
    return next();
  };
}

module.exports = { createSlidingWindowRateLimiter };


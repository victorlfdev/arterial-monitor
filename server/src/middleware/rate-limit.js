function createRateLimiter({ windowMs = 900000, maxRequests = 600, now = Date.now } = {}) {
  const clients = new Map();
  const cleanup = setInterval(() => {
    const threshold = now() - windowMs;
    for (const [ip, timestamps] of clients) {
      const active = timestamps.filter(time => time > threshold);
      if (active.length) clients.set(ip, active);
      else clients.delete(ip);
    }
  }, Math.min(windowMs, 300000));
  cleanup.unref();

  return (req, res, next) => {
    const timestamp = now();
    const active = (clients.get(req.ip) || []).filter(time => time > timestamp - windowMs);
    if (active.length >= maxRequests) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((active[0] + windowMs - timestamp) / 1000))));
      return res.status(429).json({ success: false, error: 'Muitas solicitações em pouco tempo. Tente de novo mais tarde.' });
    }
    active.push(timestamp);
    clients.set(req.ip, active);
    next();
  };
}

module.exports = { createRateLimiter };

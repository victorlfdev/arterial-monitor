const { createRateLimiter } = require('./rate-limit');

test('enforces the limit and allows requests again after the window expires', () => {
  jest.useFakeTimers();
  let time = 10000;
  const limiter = createRateLimiter({ windowMs: 1000, maxRequests: 2, now: () => time });
  const next = jest.fn();
  const res = { setHeader: jest.fn(), status: jest.fn().mockReturnThis(), json: jest.fn() };
  const req = { ip: 'test' };
  limiter(req, res, next);
  limiter(req, res, next);
  limiter(req, res, next);
  expect(next).toHaveBeenCalledTimes(2);
  expect(res.status).toHaveBeenCalledWith(429);
  // Cleanup must keep active timestamps, even if none have expired yet.
  jest.advanceTimersByTime(500);
  limiter(req, res, next);
  expect(next).toHaveBeenCalledTimes(2);
  time += 1001;
  jest.advanceTimersByTime(1001);
  limiter(req, res, next);
  expect(next).toHaveBeenCalledTimes(3);
  jest.clearAllTimers();
  jest.useRealTimers();
});

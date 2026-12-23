class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// O Express 4 não captura rejeições de handlers assíncronos.
const asyncRoute = handler => (req, res, next) => handler(req, res).catch(next);

const asObject = body => (body && typeof body === 'object' && !Array.isArray(body) ? body : {});

module.exports = { HttpError, asyncRoute, asObject };

const morgan = require('morgan');

/** Guarda só a rede, não o aparelho: 192.168.0.15 vira 192.168.0.x. */
function maskIp(ip) {
  const address = (ip || '').replace(/^::ffff:(?=\d+\.)/i, '');
  if (/^\d+\.\d+\.\d+\.\d+$/.test(address)) return address.replace(/\d+$/, 'x');
  return address ? `${address.split(':').slice(0, 2).join(':')}::x` : '-';
}

// Filtros na query string podem conter dados de saúde, então ela não vai para o log.
const requestLog = () => morgan((tokens, req, res) => [
  tokens.date(req, res, 'iso'),
  maskIp(req.ip),
  tokens.method(req, res),
  req.originalUrl.split('?')[0],
  tokens.status(req, res) || '-',
  `${tokens['response-time'](req, res) || '-'} ms`,
  req.id,
].join(' '), {
  // A verificação do Docker roda a cada 30 segundos; só interessa quando falha.
  skip: (req, res) => req.path === '/health' && res.statusCode < 400,
});

module.exports = { requestLog, maskIp };

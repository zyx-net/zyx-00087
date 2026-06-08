const { error, getHttpStatus } = require('../utils/response');

function errorHandler(err, req, res, next) {
  console.error('[' + new Date().toISOString() + '] Error:', err.message);
  console.error(err.stack);

  if (err.name === 'UnauthorizedError') {
    return res.status(401).json(error('AUTH_TOKEN_INVALID', err.message));
  }

  if (err.name === 'ValidationError') {
    return res.status(400).json(error('PARAM_INVALID', err.message));
  }

  const httpStatus = err.status || err.statusCode || 500;
  res.status(httpStatus).json(error('INTERNAL_ERROR', err.message));
}

function notFoundHandler(req, res) {
  res.status(404).json({
    code: 40400,
    message: '接口不存在',
    details: { path: req.path, method: req.method },
    timestamp: new Date().toISOString()
  });
}

module.exports = {
  errorHandler,
  notFoundHandler
};

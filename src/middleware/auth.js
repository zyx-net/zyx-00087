const jwt = require('jsonwebtoken');
const appConfig = require('../../config/app.json');
const { sendError } = require('../utils/response');
const { get } = require('../db');

function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return sendError(res, 'AUTH_UNAUTHORIZED');
  }

  const token = authHeader.slice(7);
  try {
    const decoded = jwt.verify(token, appConfig.jwtSecret);
    get('SELECT id, username, role, name, exhibitor_id FROM users WHERE id = ?', [decoded.userId]).then(user => {
      if (!user) {
        return sendError(res, 'AUTH_TOKEN_INVALID');
      }
      req.user = user;
      next();
    }).catch(err => {
      return sendError(res, 'INTERNAL_ERROR', err.message);
    });
  } catch (err) {
    return sendError(res, 'AUTH_TOKEN_INVALID', err.message);
  }
}

function requireRoles(...roles) {
  return function (req, res, next) {
    if (!req.user) {
      return sendError(res, 'AUTH_UNAUTHORIZED');
    }
    if (!roles.includes(req.user.role)) {
      return sendError(res, 'AUTH_PERMISSION_DENIED', { required: roles, actual: req.user.role });
    }
    next();
  };
}

function generateToken(user) {
  return jwt.sign(
    { userId: user.id, username: user.username, role: user.role },
    appConfig.jwtSecret,
    { expiresIn: appConfig.tokenExpiresIn }
  );
}

module.exports = {
  authenticate,
  requireRoles,
  generateToken
};

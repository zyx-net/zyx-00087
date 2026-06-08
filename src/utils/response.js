const errorCodes = require('../../config/error-codes.json');

function success(data = null, message = '操作成功') {
  return {
    code: 0,
    message,
    data,
    timestamp: new Date().toISOString()
  };
}

function error(errorKey, details = null) {
  const err = errorCodes[errorKey] || errorCodes.INTERNAL_ERROR;
  return {
    code: err.code,
    message: err.message,
    details,
    timestamp: new Date().toISOString()
  };
}

function getHttpStatus(errorKey) {
  const err = errorCodes[errorKey] || errorCodes.INTERNAL_ERROR;
  return err.httpStatus;
}

function sendSuccess(res, data = null, message = '操作成功') {
  res.json(success(data, message));
}

function sendError(res, errorKey, details = null) {
  const httpStatus = getHttpStatus(errorKey);
  res.status(httpStatus).json(error(errorKey, details));
}

module.exports = {
  success,
  error,
  getHttpStatus,
  sendSuccess,
  sendError
};

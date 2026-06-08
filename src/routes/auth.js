const express = require('express');
const bcrypt = require('bcryptjs');
const Joi = require('joi');
const { get } = require('../db');
const { sendSuccess, sendError } = require('../utils/response');
const { generateToken, authenticate } = require('../middleware/auth');
const { logAudit } = require('../utils/audit');

const router = express.Router();

const loginSchema = Joi.object({
  username: Joi.string().required().messages({ 'any.required': '缺少用户名' }),
  password: Joi.string().required().messages({ 'any.required': '缺少密码' })
});

router.post('/login', async (req, res) => {
  try {
    const { error, value } = loginSchema.validate(req.body);
    if (error) {
      return sendError(res, 'PARAM_MISSING', error.details[0].message);
    }

    const user = await get('SELECT * FROM users WHERE username = ?', [value.username]);
    if (!user) {
      return sendError(res, 'AUTH_UNAUTHORIZED', '用户名或密码错误');
    }

    const isValid = bcrypt.compareSync(value.password, user.password);
    if (!isValid) {
      return sendError(res, 'AUTH_UNAUTHORIZED', '用户名或密码错误');
    }

    const token = generateToken(user);

    await logAudit(
      user, 'login', 'user', user.id,
      null, { login: true },
      '用户登录',
      req
    );

    sendSuccess(res, {
      token,
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        name: user.name,
        exhibitor_id: user.exhibitor_id
      }
    }, '登录成功');
  } catch (err) {
    console.error('Login error:', err);
    sendError(res, 'INTERNAL_ERROR', err.message);
  }
});

router.get('/me', authenticate, (req, res) => {
  sendSuccess(res, req.user);
});

module.exports = router;

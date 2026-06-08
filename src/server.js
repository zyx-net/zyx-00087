const express = require('express');
const appConfig = require('../config/app.json');

const authRoutes = require('./routes/auth');
const applicationRoutes = require('./routes/applications');
const approvalRoutes = require('./routes/approval');
const certificateRoutes = require('./routes/certificates');
const accessRoutes = require('./routes/access');
const auditRoutes = require('./routes/audit');
const configRoutes = require('./routes/config');
const remarkRoutes = require('./routes/remarks');

const { errorHandler, notFoundHandler } = require('./middleware/error-handler');

const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
  next();
});

app.get('/api/health', (req, res) => {
  res.json({
    code: 0,
    message: '服务运行正常',
    data: {
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: process.uptime()
    }
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/applications', applicationRoutes);
app.use('/api/approvals', approvalRoutes);
app.use('/api/certificates', certificateRoutes);
app.use('/api/access', accessRoutes);
app.use('/api/audit', auditRoutes);
app.use('/api/config', configRoutes);
app.use('/api/remarks', remarkRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

const PORT = appConfig.port || 3000;
app.listen(PORT, () => {
  console.log('\n========================================');
  console.log('  展会证件管理系统 API 服务已启动');
  console.log(`  服务地址: http://localhost:${PORT}`);
  console.log('  健康检查: GET /api/health');
  console.log('========================================\n');
});

module.exports = app;

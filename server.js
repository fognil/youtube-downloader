const express = require('express');
const path = require('path');
const apiRoutes = require('./src/routes/api');
const sseRoutes = require('./src/routes/sse');
const errorHandler = require('./src/middleware/error-handler');
const downloadManager = require('./src/services/download-manager');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Routes
app.use('/api', apiRoutes);
app.use('/api', sseRoutes);

// Error handler
app.use(errorHandler);

const server = app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});

// Graceful shutdown
function shutdown(signal) {
  console.log(`\n${signal} received. Shutting down gracefully...`);
  downloadManager.shutdown();
  server.close(() => {
    console.log('Server closed.');
    process.exit(0);
  });
  // Force exit after 5 seconds
  setTimeout(() => {
    console.log('Forcing exit.');
    process.exit(1);
  }, 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

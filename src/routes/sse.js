const { Router } = require('express');
const downloadManager = require('../services/download-manager');

const router = Router();

const HEARTBEAT_INTERVAL = 15_000; // 15s keepalive

function setupSSE(res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });

  // Heartbeat to prevent connection timeout
  const heartbeat = setInterval(() => {
    res.write(': heartbeat\n\n');
  }, HEARTBEAT_INTERVAL);

  return heartbeat;
}

router.get('/progress/:batchId', (req, res) => {
  const { batchId } = req.params;
  const heartbeat = setupSSE(res);

  // Track batch completion locally to avoid O(n) check on every event
  const batchStatus = new Map();
  const current = downloadManager.getDownloadsByBatch(batchId);
  for (const dl of current) {
    batchStatus.set(dl.id, dl.status);
    res.write(`data: ${JSON.stringify(dl)}\n\n`);
  }

  const onProgress = (dl) => {
    if (dl.batchId !== batchId) return;

    res.write(`data: ${JSON.stringify(dl)}\n\n`);
    batchStatus.set(dl.id, { status: dl.status, percent: dl.percent || 0 });

    // Emit batch progress summary
    const total = batchStatus.size;
    const completed = [...batchStatus.values()].filter((s) => s.status === 'completed').length;
    const sumPercent = [...batchStatus.values()].reduce((s, v) => s + (v.percent || 0), 0);
    res.write(`event: batch\ndata: ${JSON.stringify({ batchId, total, completed, percent: Math.round(sumPercent / total) })}\n\n`);

    // Check completion using local cache
    const terminal = ['completed', 'error', 'cancelled'];
    if (total > 0 && [...batchStatus.values()].every((s) => terminal.includes(s.status))) {
      res.write(`event: done\ndata: ${JSON.stringify({ batchId })}\n\n`);
    }
  };

  downloadManager.on('progress', onProgress);

  req.on('close', () => {
    clearInterval(heartbeat);
    downloadManager.off('progress', onProgress);
  });
});

// Global progress stream (all downloads)
router.get('/progress', (req, res) => {
  const heartbeat = setupSSE(res);

  const onProgress = (dl) => {
    res.write(`data: ${JSON.stringify(dl)}\n\n`);
  };

  downloadManager.on('progress', onProgress);

  req.on('close', () => {
    clearInterval(heartbeat);
    downloadManager.off('progress', onProgress);
  });
});

module.exports = router;

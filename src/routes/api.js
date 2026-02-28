const { Router } = require('express');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { getInfo, getVersion, updateYtdlp, sanitizeUrl } = require('../services/ytdlp');
const downloadManager = require('../services/download-manager');
const rateLimiter = require('../middleware/rate-limiter');

const router = Router();

const infoLimiter = rateLimiter({ windowMs: 60_000, max: 15 });
const downloadLimiter = rateLimiter({ windowMs: 60_000, max: 30 });

// Get video/playlist info (single URL)
router.post('/info', infoLimiter, async (req, res, next) => {
  try {
    const { url } = req.body;
    if (!url || typeof url !== 'string') {
      return res.status(400).json({ error: 'URL is required' });
    }
    const cookieFile = downloadManager.getSettings().cookieFile || undefined;
    const info = await getInfo(url.trim(), { cookieFile });
    res.json(info);
  } catch (err) {
    next(err);
  }
});

// Get info for multiple URLs at once
router.post('/info/batch', infoLimiter, async (req, res, next) => {
  try {
    const { urls } = req.body;
    if (!Array.isArray(urls) || urls.length === 0) {
      return res.status(400).json({ error: 'URLs array is required' });
    }
    if (urls.length > 20) {
      return res.status(400).json({ error: 'Maximum 20 URLs per batch' });
    }

    const cookieFile = downloadManager.getSettings().cookieFile || undefined;
    const results = await Promise.allSettled(
      urls.map((url) => getInfo(url.trim(), { cookieFile }))
    );

    const items = results.map((r, i) => ({
      url: urls[i],
      ...(r.status === 'fulfilled'
        ? { ok: true, data: r.value }
        : { ok: false, error: r.reason?.message || 'Failed' }),
    }));

    res.json({ items });
  } catch (err) {
    next(err);
  }
});

// Start download(s)
router.post('/download', downloadLimiter, (req, res, next) => {
  try {
    const { items } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Items array is required' });
    }
    if (items.length > 50) {
      return res.status(400).json({ error: 'Maximum 50 items per batch' });
    }

    const result = downloadManager.createBatch(items);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// List all downloads
router.get('/downloads', (_req, res) => {
  res.json(downloadManager.getAllDownloads());
});

// Get single download info
router.get('/download/:id', (req, res) => {
  const dl = downloadManager.getDownload(req.params.id);
  if (!dl) return res.status(404).json({ error: 'Download not found' });
  res.json(dl);
});

// Serve completed file
router.get('/download/:id/file', (req, res) => {
  const result = downloadManager.getFilePath(req.params.id);
  if (!result) return res.status(404).json({ error: 'File not found or not ready' });
  res.download(result.filePath, result.filename);
});

// Serve thumbnail for a completed download
router.get('/download/:id/thumbnail', (req, res) => {
  const result = downloadManager.getThumbnailPath(req.params.id);
  if (!result) return res.status(404).json({ error: 'Thumbnail not found' });
  res.download(result.filePath, result.filename);
});

// List subtitle files for a download
router.get('/download/:id/subtitles', (req, res) => {
  const subs = downloadManager.getSubtitleFiles(req.params.id);
  res.json(subs.map((s) => ({ filename: s.filename, lang: s.lang })));
});

// Serve a specific subtitle file
router.get('/download/:id/subtitle/:lang', (req, res) => {
  const subs = downloadManager.getSubtitleFiles(req.params.id);
  const sub = subs.find((s) => s.lang === req.params.lang);
  if (!sub) return res.status(404).json({ error: 'Subtitle not found' });
  res.download(sub.path, sub.filename);
});

// Cancel/remove download
router.delete('/download/:id', (req, res) => {
  downloadManager.remove(req.params.id);
  res.json({ ok: true });
});

// Retry failed download
router.post('/download/:id/retry', (req, res) => {
  const ok = downloadManager.retry(req.params.id);
  if (!ok) return res.status(400).json({ error: 'Cannot retry this download' });
  res.json({ ok: true });
});

// Batch progress summary
router.get('/batch/:batchId/progress', (req, res) => {
  const progress = downloadManager.getBatchProgress(req.params.batchId);
  if (!progress) return res.status(404).json({ error: 'Batch not found' });
  res.json(progress);
});

// ZIP download for a batch
router.get('/batch/:batchId/zip', (req, res) => {
  const files = downloadManager.getCompletedByBatch(req.params.batchId);
  if (!files || files.length === 0) {
    return res.status(404).json({ error: 'No completed files in this batch' });
  }

  const existingFiles = files.filter((f) => fs.existsSync(f.filePath));
  if (existingFiles.length === 0) {
    return res.status(404).json({ error: 'Downloaded files no longer exist on disk' });
  }

  const zipName = `batch-${req.params.batchId.slice(0, 8)}.zip`;
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);

  const filePaths = existingFiles.map((f) => f.filePath);
  const proc = spawn('zip', ['-j', '-', ...filePaths]);

  proc.stdout.pipe(res);
  proc.stderr.on('data', (d) => console.error('[zip]', d.toString()));
  proc.on('close', (code) => {
    if (code !== 0 && !res.headersSent) {
      res.status(500).json({ error: 'Failed to create ZIP' });
    }
  });

  req.on('close', () => proc.kill());
});

// Settings
router.get('/settings', (_req, res) => {
  res.json(downloadManager.getSettings());
});

router.put('/settings', (req, res) => {
  downloadManager.updateSettings(req.body);
  res.json(downloadManager.getSettings());
});

// yt-dlp version and update
router.get('/ytdlp/version', (_req, res) => {
  const version = getVersion();
  res.json({ version: version || 'not installed' });
});

router.post('/ytdlp/update', async (_req, res, next) => {
  try {
    const output = await updateYtdlp();
    const version = getVersion();
    res.json({ output, version });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

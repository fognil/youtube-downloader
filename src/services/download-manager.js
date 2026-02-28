const { EventEmitter } = require('events');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { execSync } = require('child_process');
const { startDownload, DOWNLOADS_DIR } = require('./ytdlp');

const MAX_CONCURRENT = 3;
const MAX_RETRIES = 2;

class DownloadManager extends EventEmitter {
  constructor() {
    super();
    this.downloads = new Map();  // id -> download state
    this.queue = [];             // ids waiting to start
    this.active = 0;
    this._processing = false;   // Guard against re-entrant queue processing
    this.settings = {
      sponsorBlock: false,
      rateLimit: '',         // e.g. "5M", "500K", "" for unlimited
      cookieFile: '',        // path to cookies.txt
      writeThumbnail: false, // save thumbnail alongside video
      filenameTemplate: '',  // custom yt-dlp output template
    };
    try {
      fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });
    } catch (err) {
      console.error('[DownloadManager] Failed to create downloads dir:', err.message);
    }
  }

  updateSettings(settings) {
    if (settings.sponsorBlock !== undefined) this.settings.sponsorBlock = settings.sponsorBlock;
    if (settings.rateLimit !== undefined) this.settings.rateLimit = settings.rateLimit;
    if (settings.cookieFile !== undefined) this.settings.cookieFile = settings.cookieFile;
    if (settings.writeThumbnail !== undefined) this.settings.writeThumbnail = settings.writeThumbnail;
    if (settings.filenameTemplate !== undefined) this.settings.filenameTemplate = settings.filenameTemplate;
  }

  getSettings() {
    return { ...this.settings };
  }

  checkDiskSpace() {
    try {
      const output = execSync(`df -k "${DOWNLOADS_DIR}"`, { encoding: 'utf8' });
      const lines = output.trim().split('\n');
      if (lines.length >= 2) {
        const parts = lines[1].split(/\s+/);
        const availKB = parseInt(parts[3], 10);
        const availMB = Math.round(availKB / 1024);
        return { availMB, ok: availMB > 100 };
      }
    } catch { /* ignore */ }
    return { availMB: -1, ok: true };
  }

  createBatch(items) {
    const disk = this.checkDiskSpace();
    if (!disk.ok) {
      throw Object.assign(new Error(`Low disk space (${disk.availMB}MB remaining). Free up space before downloading.`), { status: 507 });
    }

    const batchId = crypto.randomUUID();
    const ids = [];

    for (const item of items) {
      const id = crypto.randomUUID();
      const safeName = (item.title || 'video').replace(/[^\w\s.-]/g, '').trim().substring(0, 100);
      const ext = item.formatId.includes('mp3') ? 'mp3'
        : item.formatId.includes('m4a') ? 'm4a'
        : 'mp4';
      const filename = `${safeName}.${ext}`;
      const outputPath = path.join(DOWNLOADS_DIR, `${id}_${filename}`);

      this.downloads.set(id, {
        id,
        batchId,
        url: item.url,
        formatId: item.formatId,
        title: item.title || 'Unknown',
        thumbnail: item.thumbnail || null,
        subtitleLangs: item.subtitleLangs || [],
        filename,
        outputPath,
        status: 'queued',
        percent: 0,
        speed: '',
        eta: '',
        error: null,
        proc: null,
        retries: 0,
        stderrBuf: '',  // Capture stderr for error messages
      });

      ids.push(id);
      this.queue.push(id);
    }

    this._processQueue();
    return { batchId, ids };
  }

  _processQueue() {
    // Guard: prevent re-entrant calls from causing active count drift
    if (this._processing) return;
    this._processing = true;
    try {
      while (this.active < MAX_CONCURRENT && this.queue.length > 0) {
        const id = this.queue.shift();
        this._startDownload(id);
      }
    } finally {
      this._processing = false;
    }
  }

  _startDownload(id) {
    const dl = this.downloads.get(id);
    if (!dl || dl.status === 'cancelled') return;

    this.active++;
    dl.status = 'downloading';
    dl.percent = 0;
    dl.error = null;
    dl.stderrBuf = '';
    this._emit(dl);

    const proc = startDownload(dl.url, {
      formatId: dl.formatId,
      outputPath: dl.outputPath,
      subtitleLangs: dl.subtitleLangs,
      sponsorBlock: this.settings.sponsorBlock,
      rateLimit: this.settings.rateLimit,
      cookieFile: this.settings.cookieFile || undefined,
      writeThumbnail: this.settings.writeThumbnail,
      filenameTemplate: this.settings.filenameTemplate || undefined,
    }, (progress) => {
      dl.percent = progress.percent;
      dl.speed = progress.speed;
      dl.eta = progress.eta;
      this._emit(dl);
    });

    dl.proc = proc;

    // Capture stderr for meaningful error messages
    proc.stderr.on('data', (data) => {
      // Keep last 500 chars of stderr
      dl.stderrBuf = (dl.stderrBuf + data.toString()).slice(-500);
    });

    proc.on('close', (code) => {
      this.active--;
      dl.proc = null;

      if (dl.status === 'cancelled') {
        this._cleanup(dl);
      } else if (code === 0) {
        dl.status = 'completed';
        dl.percent = 100;
        dl.speed = '';
        dl.eta = '';
        this._resolveOutputFile(dl);
        this._emit(dl);
      } else {
        // Auto-retry logic
        if (dl.retries < MAX_RETRIES) {
          dl.retries++;
          dl.status = 'queued';
          dl.percent = 0;
          dl.error = null;
          dl.speed = '';
          dl.eta = '';
          this._emit(dl);
          this.queue.push(id);
        } else {
          dl.status = 'error';
          // Use captured stderr for a meaningful error message
          const reason = this._extractErrorReason(dl.stderrBuf);
          dl.error = reason || `Download failed after ${MAX_RETRIES + 1} attempts`;
          this._emit(dl);
        }
      }

      // Use setImmediate to avoid re-entrant stack issues
      setImmediate(() => this._processQueue());
    });

    proc.on('error', (err) => {
      this.active--;
      dl.proc = null;
      dl.status = 'error';
      dl.error = err.message;
      this._emit(dl);
      setImmediate(() => this._processQueue());
    });
  }

  _extractErrorReason(stderr) {
    if (!stderr) return null;
    // Common yt-dlp error patterns
    const patterns = [
      /ERROR:\s*(.+)/i,
      /Video unavailable/i,
      /Private video/i,
      /Sign in to confirm your age/i,
      /This video is not available/i,
      /unable to download/i,
    ];
    for (const pat of patterns) {
      const m = stderr.match(pat);
      if (m) return m[1] || m[0];
    }
    // Return last non-empty line
    const lines = stderr.trim().split('\n').filter(Boolean);
    return lines.length > 0 ? lines[lines.length - 1].substring(0, 200) : null;
  }

  _resolveOutputFile(dl) {
    try {
      const dir = path.dirname(dl.outputPath);
      const prefix = dl.id + '_';
      const files = fs.readdirSync(dir).filter((f) => f.startsWith(prefix));
      if (files.length > 0) {
        // Main video/audio file
        const mainFile = files.find((f) => !f.endsWith('.srt') && !f.endsWith('.vtt') && !f.endsWith('.jpg') && !f.endsWith('.webp') && !f.endsWith('.png')) || files[0];
        dl.outputPath = path.join(dir, mainFile);
        dl.filename = mainFile.replace(/^[^_]+_/, '');

        // Track subtitle files separately
        const subFiles = files.filter((f) => f.endsWith('.srt') || f.endsWith('.vtt'));
        dl.subtitleFiles = subFiles.map((f) => ({
          path: path.join(dir, f),
          filename: f.replace(/^[^_]+_/, ''),
          lang: f.match(/\.(\w+)\.(srt|vtt)$/)?.[1] || 'unknown',
        }));
      }
    } catch { /* ignore */ }
  }

  cancel(id) {
    const dl = this.downloads.get(id);
    if (!dl) return false;

    if (dl.status === 'queued') {
      this.queue = this.queue.filter((qId) => qId !== id);
      dl.status = 'cancelled';
      this._emit(dl);
      return true;
    }

    if (dl.status === 'downloading' && dl.proc) {
      dl.status = 'cancelled';
      dl.proc.kill('SIGTERM');
      this._emit(dl);
      return true;
    }

    return false;
  }

  retry(id) {
    const dl = this.downloads.get(id);
    if (!dl || dl.status !== 'error') return false;
    dl.retries = 0;
    dl.status = 'queued';
    dl.percent = 0;
    dl.error = null;
    this._emit(dl);
    this.queue.push(id);
    this._processQueue();
    return true;
  }

  remove(id) {
    this.cancel(id);
    const dl = this.downloads.get(id);
    if (dl) {
      this._cleanup(dl);
      this.downloads.delete(id);
    }
  }

  _cleanup(dl) {
    try {
      const dir = path.dirname(dl.outputPath);
      const prefix = dl.id + '_';
      if (fs.existsSync(dir)) {
        for (const f of fs.readdirSync(dir)) {
          if (f.startsWith(prefix)) {
            fs.unlinkSync(path.join(dir, f));
          }
        }
      }
    } catch { /* ignore cleanup errors */ }
  }

  getDownload(id) {
    const dl = this.downloads.get(id);
    if (!dl) return null;
    return this._serialize(dl);
  }

  getAllDownloads() {
    return [...this.downloads.values()].map((dl) => this._serialize(dl));
  }

  getDownloadsByBatch(batchId) {
    return [...this.downloads.values()]
      .filter((dl) => dl.batchId === batchId)
      .map((dl) => this._serialize(dl));
  }

  getCompletedByBatch(batchId) {
    return [...this.downloads.values()]
      .filter((dl) => dl.batchId === batchId && dl.status === 'completed')
      .map((dl) => ({ filePath: dl.outputPath, filename: dl.filename }));
  }

  getBatchProgress(batchId) {
    const items = [...this.downloads.values()].filter((dl) => dl.batchId === batchId);
    if (items.length === 0) return null;
    const total = items.length;
    const completed = items.filter((d) => d.status === 'completed').length;
    const failed = items.filter((d) => d.status === 'error').length;
    const cancelled = items.filter((d) => d.status === 'cancelled').length;
    const sumPercent = items.reduce((s, d) => s + (d.percent || 0), 0);
    return {
      total,
      completed,
      failed,
      cancelled,
      active: total - completed - failed - cancelled,
      percent: Math.round(sumPercent / total),
    };
  }

  getThumbnailPath(id) {
    const dl = this.downloads.get(id);
    if (!dl || dl.status !== 'completed') return null;
    const dir = path.dirname(dl.outputPath);
    const prefix = dl.id + '_';
    try {
      const thumbFile = fs.readdirSync(dir).find((f) => f.startsWith(prefix) && /\.(jpg|jpeg|png|webp)$/i.test(f));
      if (thumbFile) return { filePath: path.join(dir, thumbFile), filename: thumbFile.replace(/^[^_]+_/, '') };
    } catch { /* ignore */ }
    return null;
  }

  getSubtitleFiles(id) {
    const dl = this.downloads.get(id);
    if (!dl || dl.status !== 'completed') return [];
    return (dl.subtitleFiles || []).filter((s) => fs.existsSync(s.path));
  }

  getFilePath(id) {
    const dl = this.downloads.get(id);
    if (!dl || dl.status !== 'completed') return null;
    if (!fs.existsSync(dl.outputPath)) return null;
    return { filePath: dl.outputPath, filename: dl.filename };
  }

  shutdown() {
    for (const dl of this.downloads.values()) {
      if (dl.proc) {
        dl.proc.kill('SIGTERM');
      }
    }
  }

  _serialize(dl) {
    return {
      id: dl.id,
      batchId: dl.batchId,
      url: dl.url,
      title: dl.title,
      thumbnail: dl.thumbnail,
      filename: dl.filename,
      status: dl.status,
      percent: dl.percent,
      speed: dl.speed,
      eta: dl.eta,
      error: dl.error,
      retries: dl.retries,
      hasSubtitles: (dl.subtitleFiles || []).length > 0,
      subtitleFiles: (dl.subtitleFiles || []).map((s) => ({ filename: s.filename, lang: s.lang })),
    };
  }

  _emit(dl) {
    this.emit('progress', this._serialize(dl));
  }
}

module.exports = new DownloadManager();

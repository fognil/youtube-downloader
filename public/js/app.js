const App = {
  currentInfo: null,
  lastBatchId: null,
  notificationsEnabled: false,
  _historyCache: null,
  _historyTimer: null,

  init() {
    UI.init();
    this._bindEvents();
    this._initDragDrop();
    this._initKeyboardShortcuts();
    this._initAutoResizeTextarea();
    this._loadSettings();
    this._loadHistory();
    this._loadYtdlpVersion();
  },

  // ── Event Binding ───────────────────────────────────────

  _bindEvents() {
    UI.els.fetchBtn.addEventListener('click', () => this.fetchInfo());
    UI.els.urlInput.addEventListener('keydown', (e) => {
      // Enter without Shift = fetch (Shift+Enter = new line in textarea)
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.fetchInfo();
      }
    });
    UI.els.urlInput.addEventListener('paste', () => {
      setTimeout(() => this.fetchInfo(), 150);
    });
    UI.els.videoDownloadBtn.addEventListener('click', () => this.downloadVideo());
    UI.els.playlistDownloadBtn.addEventListener('click', () => this.downloadPlaylist());
    UI.els.selectAllCb.addEventListener('change', (e) => UI.toggleSelectAll(e.target.checked));

    // Multi-URL panel
    UI.els.multiDownloadBtn.addEventListener('click', () => this.downloadMultiUrl());
    UI.els.multiSelectAllCb.addEventListener('change', (e) => UI.toggleMultiSelectAll(e.target.checked));

    // Video preview
    UI.els.previewOverlay.addEventListener('click', (e) => { e.stopPropagation(); UI.togglePreview(); });
    UI.els.videoThumb.addEventListener('click', () => UI.togglePreview());

    // Subtitle toggles
    UI.els.subtitleCb.addEventListener('change', () => {
      UI.els.subtitleLang.classList.toggle('hidden', !UI.els.subtitleCb.checked);
    });
    UI.els.playlistSubtitleCb.addEventListener('change', () => {
      UI.els.playlistSubtitleLang.classList.toggle('hidden', !UI.els.playlistSubtitleCb.checked);
    });
    UI.els.multiSubtitleCb.addEventListener('change', () => {
      UI.els.multiSubtitleLang.classList.toggle('hidden', !UI.els.multiSubtitleCb.checked);
    });

    // Settings
    UI.els.settingsToggle.addEventListener('click', () => {
      UI.els.settingsSection.classList.toggle('hidden');
    });
    UI.els.saveSettingsBtn.addEventListener('click', () => this._saveSettings());
    UI.els.notificationsCb.addEventListener('change', () => this._toggleNotifications());
    UI.els.updateYtdlpBtn.addEventListener('click', () => this._updateYtdlp());

    // Shortcuts
    UI.els.shortcutsBtn.addEventListener('click', () => {
      UI.els.shortcutsModal.classList.toggle('hidden');
    });

    // Clear history
    UI.els.clearHistoryBtn.addEventListener('click', async () => {
      const ok = await UI.confirm('Clear all download history?');
      if (ok) {
        this._historyCache = [];
        Utils.storage.remove('download-history');
        UI.els.downloadsList.innerHTML = '';
        UI.els.downloadsSection.classList.add('hidden');
        UI.toast('History cleared', 'info');
      }
    });
  },

  // ── Textarea Auto-Resize ────────────────────────────────

  _initAutoResizeTextarea() {
    const ta = UI.els.urlInput;
    ta.addEventListener('input', () => {
      ta.style.height = 'auto';
      const lines = ta.value.split('\n').length;
      ta.rows = Math.min(Math.max(1, lines), 6);
    });
  },

  // ── Keyboard Shortcuts ──────────────────────────────────

  _initKeyboardShortcuts() {
    document.addEventListener('keydown', (e) => {
      // Don't fire shortcuts when typing in inputs (except our URL textarea)
      const tag = e.target.tagName;
      const isUrlInput = e.target === UI.els.urlInput;

      // ? = show shortcuts (only if not in an input)
      if (e.key === '?' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
        UI.els.shortcutsModal.classList.toggle('hidden');
        return;
      }

      // Escape = close modals
      if (e.key === 'Escape') {
        UI.els.shortcutsModal.classList.add('hidden');
        return;
      }

      const mod = e.metaKey || e.ctrlKey;

      // Ctrl+, = toggle settings
      if (mod && e.key === ',') {
        e.preventDefault();
        UI.els.settingsSection.classList.toggle('hidden');
        return;
      }

      // Ctrl+Enter = download current
      if (mod && e.key === 'Enter') {
        e.preventDefault();
        if (this.currentInfo?.type === 'video') {
          this.downloadVideo();
        } else if (!UI.els.multiUrlSection.classList.contains('hidden')) {
          this.downloadMultiUrl();
        } else if (!UI.els.playlistSection.classList.contains('hidden')) {
          this.downloadPlaylist();
        }
        return;
      }
    });
  },

  // ── Drag & Drop ─────────────────────────────────────────

  _initDragDrop() {
    const zone = UI.els.dropZone;
    let dragCount = 0;

    zone.addEventListener('dragenter', (e) => {
      e.preventDefault();
      dragCount++;
      zone.classList.add('drag-over');
      UI.els.dropHint.classList.remove('hidden');
    });
    zone.addEventListener('dragleave', (e) => {
      e.preventDefault();
      dragCount--;
      if (dragCount <= 0) {
        dragCount = 0;
        zone.classList.remove('drag-over');
        UI.els.dropHint.classList.add('hidden');
      }
    });
    zone.addEventListener('dragover', (e) => e.preventDefault());
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      dragCount = 0;
      zone.classList.remove('drag-over');
      UI.els.dropHint.classList.add('hidden');
      const text = e.dataTransfer.getData('text/plain') || e.dataTransfer.getData('text/uri-list') || '';
      if (text) {
        UI.els.urlInput.value = text.trim();
        UI.els.urlInput.dispatchEvent(new Event('input'));
        this.fetchInfo();
      }
    });
  },

  // ── Settings ────────────────────────────────────────────

  async _loadSettings() {
    try {
      const remote = await API.getSettings();
      UI.els.sponsorBlockCb.checked = remote.sponsorBlock || false;
      UI.els.rateLimitInput.value = remote.rateLimit || '';
      UI.els.cookieInput.value = remote.cookieFile || '';
      UI.els.filenameInput.value = remote.filenameTemplate || '';
      UI.els.thumbnailCb.checked = remote.writeThumbnail || false;
    } catch { /* ignore */ }

    this.notificationsEnabled = Utils.storage.get('notifications-enabled', false);
    UI.els.notificationsCb.checked = this.notificationsEnabled;
  },

  async _saveSettings() {
    const settings = {
      sponsorBlock: UI.els.sponsorBlockCb.checked,
      rateLimit: UI.els.rateLimitInput.value.trim(),
      cookieFile: UI.els.cookieInput.value.trim(),
      filenameTemplate: UI.els.filenameInput.value.trim(),
      writeThumbnail: UI.els.thumbnailCb.checked,
    };
    try {
      await API.saveSettings(settings);
      UI.toast('Settings saved', 'success');
    } catch {
      UI.toast('Failed to save settings', 'error');
    }
  },

  _toggleNotifications() {
    if (UI.els.notificationsCb.checked) {
      if ('Notification' in window && Notification.permission !== 'granted') {
        Notification.requestPermission().then((perm) => {
          if (perm !== 'granted') {
            UI.els.notificationsCb.checked = false;
            UI.toast('Notification permission denied', 'warning');
          }
        });
      }
    }
    this.notificationsEnabled = UI.els.notificationsCb.checked;
    Utils.storage.set('notifications-enabled', this.notificationsEnabled);
  },

  _notify(title, body) {
    if (!this.notificationsEnabled) return;
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(title, { body });
    }
  },

  // ── yt-dlp Version / Update ─────────────────────────────

  async _loadYtdlpVersion() {
    try {
      const { version } = await API.getYtdlpVersion();
      UI.els.ytdlpVersion.textContent = `yt-dlp ${version}`;
    } catch { /* ignore */ }
  },

  async _updateYtdlp() {
    UI.els.updateYtdlpBtn.disabled = true;
    UI.els.updateYtdlpBtn.textContent = 'Updating...';
    try {
      const { output, version } = await API.updateYtdlp();
      UI.els.ytdlpVersion.textContent = `yt-dlp ${version}`;
      UI.toast(output.includes('up to date') ? 'yt-dlp is already up to date' : `Updated to ${version}`, 'success');
    } catch (err) {
      UI.toast(`Update failed: ${err.message}`, 'error');
    } finally {
      UI.els.updateYtdlpBtn.disabled = false;
      UI.els.updateYtdlpBtn.textContent = 'Update yt-dlp';
    }
  },

  // ── Download History (debounced writes) ─────────────────

  _loadHistory() {
    this._historyCache = Utils.storage.get('download-history', []);
    if (this._historyCache.length > 0) {
      for (const dl of [...this._historyCache].reverse()) {
        UI.addDownloadCard(dl);
      }
    }
  },

  _saveToHistory(dl) {
    if (!this._historyCache) this._historyCache = [];
    const idx = this._historyCache.findIndex((h) => h.id === dl.id);
    if (idx >= 0) this._historyCache[idx] = dl;
    else this._historyCache.push(dl);
    if (this._historyCache.length > 100) this._historyCache.splice(0, this._historyCache.length - 100);
    if (!this._historyTimer) {
      this._historyTimer = setTimeout(() => {
        Utils.storage.set('download-history', this._historyCache);
        this._historyTimer = null;
      }, 2000);
    }
  },

  _flushHistory() {
    if (this._historyTimer) {
      clearTimeout(this._historyTimer);
      this._historyTimer = null;
    }
    if (this._historyCache) Utils.storage.set('download-history', this._historyCache);
  },

  // ── Fetch Info (single or multi) ────────────────────────

  async fetchInfo() {
    const raw = UI.els.urlInput.value.trim();
    if (!raw) return;

    // Detect multiple URLs (newline-separated)
    const urls = raw.split('\n').map((l) => l.trim()).filter(Boolean);

    UI.hideError();
    UI.setLoading(true);

    try {
      if (urls.length > 1) {
        // Multi-URL batch fetch
        const { items } = await API.fetchInfoBatch(urls);
        UI.showMultiUrl(items);
      } else {
        // Single URL
        const info = await API.fetchInfo(urls[0]);
        this.currentInfo = info;

        if (info.type === 'video') {
          UI.showVideo(info.video);
        } else if (info.type === 'playlist') {
          UI.showPlaylist(info.playlist);
        }
      }
    } catch (err) {
      UI.showError(err.message);
    } finally {
      UI.setLoading(false);
    }
  },

  // ── Download Helpers ────────────────────────────────────

  _subscribeProgress(batchId, ids, totalCount) {
    UI.updateBatchProgress({ total: totalCount, completed: 0, percent: 0 });

    let completedCount = 0;
    Progress.subscribe(batchId, (dl) => {
      UI.updateDownloadCard(dl);
      this._saveToHistory(dl);
      if (dl.status === 'completed') {
        completedCount++;
        if (completedCount === totalCount) {
          this._flushHistory();
          UI.hideBatchProgress();
          if (totalCount > 1) {
            this._notify('Batch Complete', `All ${completedCount} downloads finished`);
            UI.toast(`All ${completedCount} downloads complete!`, 'success');
            UI.showZipButton(batchId);
          } else {
            this._notify('Download Complete', dl.title);
            UI.toast(`Downloaded: ${dl.title}`, 'success');
          }
        }
      }
    }, {
      onBatch: (data) => UI.updateBatchProgress(data),
      onDone: () => UI.hideBatchProgress(),
    });
  },

  // ── Download Video ──────────────────────────────────────

  async downloadVideo() {
    if (!this.currentInfo || this.currentInfo.type !== 'video') return;

    const video = this.currentInfo.video;
    const formatId = UI.els.videoFormat.value;
    const subtitleLangs = [];
    if (UI.els.subtitleCb.checked && UI.els.subtitleLang.value) {
      subtitleLangs.push(UI.els.subtitleLang.value);
    }

    try {
      const { batchId, ids } = await API.startDownload([{
        url: video.url, formatId, title: video.title, thumbnail: video.thumbnail, subtitleLangs,
      }]);
      this.lastBatchId = batchId;

      for (const id of ids) {
        const dl = { id, batchId, title: video.title, thumbnail: video.thumbnail, status: 'queued', percent: 0, speed: '', eta: '' };
        UI.addDownloadCard(dl);
        this._saveToHistory(dl);
      }

      this._subscribeProgress(batchId, ids, ids.length);
      UI.toast('Download started', 'info');
    } catch (err) {
      UI.showError(err.message);
    }
  },

  // ── Download Playlist ───────────────────────────────────

  async downloadPlaylist() {
    const selected = UI.getSelectedPlaylistItems();
    if (selected.length === 0) return;
    const subtitleLangs = [];
    if (UI.els.playlistSubtitleCb.checked && UI.els.playlistSubtitleLang.value.trim()) {
      subtitleLangs.push(UI.els.playlistSubtitleLang.value.trim());
    }
    await this._downloadItems(selected, UI.els.playlistFormat.value, subtitleLangs);
  },

  // ── Download Multi-URL ──────────────────────────────────

  async downloadMultiUrl() {
    const selected = UI.getSelectedMultiItems();
    if (selected.length === 0) return;
    const subtitleLangs = [];
    if (UI.els.multiSubtitleCb.checked && UI.els.multiSubtitleLang.value.trim()) {
      subtitleLangs.push(UI.els.multiSubtitleLang.value.trim());
    }
    await this._downloadItems(selected, UI.els.multiUrlFormat.value, subtitleLangs);
  },

  async _downloadItems(selected, formatId, subtitleLangs = []) {
    const items = selected.map((s) => ({
      url: s.url, formatId, title: s.title, thumbnail: s.thumbnail, subtitleLangs,
    }));

    try {
      const { batchId, ids } = await API.startDownload(items);
      this.lastBatchId = batchId;

      ids.forEach((id, i) => {
        const dl = { id, batchId, title: items[i].title, thumbnail: items[i].thumbnail, status: 'queued', percent: 0, speed: '', eta: '' };
        UI.addDownloadCard(dl);
        this._saveToHistory(dl);
      });

      this._subscribeProgress(batchId, ids, ids.length);
      UI.toast(`Started ${items.length} downloads`, 'info');
    } catch (err) {
      UI.showError(err.message);
    }
  },

  // ── Cancel / Retry ──────────────────────────────────────

  async cancelDownload(id) {
    const ok = await UI.confirm('Cancel this download?');
    if (!ok) return;
    try {
      await API.cancelDownload(id);
      UI.toast('Download cancelled', 'info');
    } catch {
      UI.toast('Failed to cancel download', 'error');
    }
  },

  async retryDownload(id) {
    try {
      await API.retryDownload(id);
      UI.toast('Retrying download...', 'info');
    } catch (err) {
      UI.toast(err.message, 'error');
    }
  },
};

window.addEventListener('beforeunload', () => App._flushHistory());
document.addEventListener('DOMContentLoaded', () => App.init());

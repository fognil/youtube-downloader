const UI = {
  els: {},
  _cardCache: new Map(),

  init() {
    this.els = {
      urlInput: document.getElementById('url-input'),
      fetchBtn: document.getElementById('fetch-btn'),
      inputError: document.getElementById('input-error'),
      dropZone: document.getElementById('drop-zone'),
      dropHint: document.getElementById('drop-hint'),
      loadingSection: document.getElementById('loading-section'),
      videoSection: document.getElementById('video-section'),
      videoPreview: document.getElementById('video-preview'),
      videoIframe: document.getElementById('video-iframe'),
      videoThumb: document.getElementById('video-thumb'),
      previewOverlay: document.getElementById('preview-overlay'),
      videoTitle: document.getElementById('video-title'),
      videoChannel: document.getElementById('video-channel'),
      videoDuration: document.getElementById('video-duration'),
      videoFormat: document.getElementById('video-format'),
      videoDownloadBtn: document.getElementById('video-download-btn'),
      subtitleCb: document.getElementById('subtitle-cb'),
      subtitleLabel: document.getElementById('subtitle-label'),
      subtitleLang: document.getElementById('subtitle-lang'),
      playlistSection: document.getElementById('playlist-section'),
      playlistTitle: document.getElementById('playlist-title'),
      playlistCount: document.getElementById('playlist-count'),
      playlistFormat: document.getElementById('playlist-format'),
      selectAllCb: document.getElementById('select-all-cb'),
      playlistSubtitleCb: document.getElementById('playlist-subtitle-cb'),
      playlistSubtitleLang: document.getElementById('playlist-subtitle-lang'),
      playlistDownloadBtn: document.getElementById('playlist-download-btn'),
      playlistItems: document.getElementById('playlist-items'),
      multiUrlSection: document.getElementById('multi-url-section'),
      multiUrlCount: document.getElementById('multi-url-count'),
      multiUrlFormat: document.getElementById('multi-url-format'),
      multiSubtitleCb: document.getElementById('multi-subtitle-cb'),
      multiSubtitleLang: document.getElementById('multi-subtitle-lang'),
      multiSelectAllCb: document.getElementById('multi-select-all-cb'),
      multiDownloadBtn: document.getElementById('multi-download-btn'),
      multiUrlItems: document.getElementById('multi-url-items'),
      downloadsSection: document.getElementById('downloads-section'),
      downloadsList: document.getElementById('downloads-list'),
      batchProgress: document.getElementById('batch-progress'),
      batchProgressBar: document.getElementById('batch-progress-bar'),
      batchProgressText: document.getElementById('batch-progress-text'),
      batchProgressPct: document.getElementById('batch-progress-pct'),
      zipBtn: document.getElementById('zip-btn'),
      clearHistoryBtn: document.getElementById('clear-history-btn'),
      settingsToggle: document.getElementById('settings-toggle'),
      settingsSection: document.getElementById('settings-section'),
      sponsorBlockCb: document.getElementById('sponsorblock-cb'),
      rateLimitInput: document.getElementById('rate-limit-input'),
      cookieInput: document.getElementById('cookie-input'),
      filenameInput: document.getElementById('filename-input'),
      thumbnailCb: document.getElementById('thumbnail-cb'),
      notificationsCb: document.getElementById('notifications-cb'),
      saveSettingsBtn: document.getElementById('save-settings-btn'),
      updateYtdlpBtn: document.getElementById('update-ytdlp-btn'),
      ytdlpVersion: document.getElementById('ytdlp-version'),
      shortcutsBtn: document.getElementById('shortcuts-btn'),
      shortcutsModal: document.getElementById('shortcuts-modal'),
      toastContainer: document.getElementById('toast-container'),
    };
  },

  // ── Toasts ──────────────────────────────────────────────

  toast(message, type = 'info', duration = 4000) {
    const colors = {
      info: 'bg-blue-600',
      success: 'bg-green-600',
      error: 'bg-red-600',
      warning: 'bg-yellow-600',
    };
    const el = document.createElement('div');
    el.className = `toast ${colors[type] || colors.info} text-white text-sm px-4 py-3 rounded-lg shadow-lg flex items-center gap-2`;
    el.innerHTML = `<span>${Utils.escapeHtml(message)}</span>`;
    this.els.toastContainer.appendChild(el);
    setTimeout(() => {
      el.classList.add('removing');
      el.addEventListener('animationend', () => el.remove());
    }, duration);
  },

  // ── Confirm Dialog ──────────────────────────────────────

  confirm(message) {
    return new Promise((resolve) => {
      const backdrop = document.createElement('div');
      backdrop.className = 'confirm-backdrop fixed inset-0 z-50 flex items-center justify-center';
      backdrop.innerHTML = `
        <div class="bg-yt-card border border-yt-border rounded-lg p-6 max-w-sm mx-4 shadow-xl">
          <p class="text-sm mb-4">${Utils.escapeHtml(message)}</p>
          <div class="flex justify-end gap-2">
            <button class="cancel-btn bg-yt-hover hover:bg-yt-border text-sm px-4 py-1.5 rounded transition">Cancel</button>
            <button class="ok-btn bg-yt-red hover:bg-red-700 text-white text-sm px-4 py-1.5 rounded transition">Confirm</button>
          </div>
        </div>
      `;
      document.body.appendChild(backdrop);
      const cleanup = (result) => { backdrop.remove(); document.removeEventListener('keydown', onKey); resolve(result); };
      const onKey = (e) => { if (e.key === 'Escape') cleanup(false); };
      backdrop.querySelector('.ok-btn').onclick = () => cleanup(true);
      backdrop.querySelector('.cancel-btn').onclick = () => cleanup(false);
      backdrop.addEventListener('click', (e) => { if (e.target === backdrop) cleanup(false); });
      document.addEventListener('keydown', onKey);
    });
  },

  // ── Errors ──────────────────────────────────────────────

  showError(msg) {
    this.els.inputError.textContent = msg;
    this.els.inputError.classList.remove('hidden');
    this.toast(msg, 'error');
  },

  hideError() {
    this.els.inputError.classList.add('hidden');
  },

  // ── Loading ─────────────────────────────────────────────

  setLoading(on) {
    this.els.fetchBtn.disabled = on;
    this.els.fetchBtn.textContent = on ? 'Loading...' : 'Fetch Info';
    this.els.loadingSection.classList.toggle('hidden', !on);
    if (on) {
      this.els.videoSection.classList.add('hidden');
      this.els.playlistSection.classList.add('hidden');
      this.els.multiUrlSection.classList.add('hidden');
      this.els.videoPreview.classList.add('hidden');
      this.els.videoIframe.src = '';
    }
  },

  // ── Video Panel ─────────────────────────────────────────

  showVideo(video) {
    this.els.videoSection.classList.remove('hidden');
    this.els.videoThumb.src = video.thumbnail || '';
    this.els.videoThumb.classList.toggle('hidden', !video.thumbnail);
    this.els.previewOverlay.classList.toggle('hidden', !video.thumbnail);
    this.els.videoTitle.textContent = video.title;
    this.els.videoChannel.textContent = video.channel;
    this.els.videoDuration.textContent = Utils.formatDuration(video.duration);

    this.els.videoFormat.innerHTML = '';
    for (const f of video.formats) {
      const opt = document.createElement('option');
      opt.value = f.formatId;
      opt.textContent = f.label + (f.filesize ? ` (~${Utils.formatBytes(f.filesize)})` : '');
      this.els.videoFormat.appendChild(opt);
    }

    this.els.subtitleCb.checked = false;
    this.els.subtitleLang.classList.add('hidden');
    if (video.subtitles && video.subtitles.length > 0) {
      this.els.subtitleLabel.classList.remove('hidden');
      this.els.subtitleLang.innerHTML = '';
      for (const lang of video.subtitles) {
        const opt = document.createElement('option');
        opt.value = lang.replace(' (auto)', '');
        opt.textContent = lang;
        this.els.subtitleLang.appendChild(opt);
      }
    } else {
      this.els.subtitleLabel.classList.add('hidden');
    }

    this._currentVideoId = video.id;
  },

  togglePreview() {
    if (!this._currentVideoId) return;
    const showing = !this.els.videoPreview.classList.contains('hidden');
    if (showing) {
      this.els.videoPreview.classList.add('hidden');
      this.els.videoIframe.src = '';
    } else {
      this.els.videoPreview.classList.remove('hidden');
      this.els.videoIframe.src = `https://www.youtube.com/embed/${this._currentVideoId}?autoplay=1`;
    }
  },

  // ── Multi-URL Panel ─────────────────────────────────────

  showMultiUrl(items) {
    // items: [{ url, ok, data?, error? }]
    this.els.multiUrlSection.classList.remove('hidden');
    const valid = items.filter((i) => i.ok);
    this.els.multiUrlCount.textContent = `${valid.length} of ${items.length} URLs resolved`;
    this.els.multiSelectAllCb.checked = true;

    this.els.multiUrlItems.innerHTML = '';
    for (const item of items) {
      const div = document.createElement('div');
      div.className = 'playlist-item flex items-center gap-3 p-3';

      if (item.ok && item.data?.type === 'video') {
        const v = item.data.video;
        div.innerHTML = `
          <input type="checkbox" checked class="multi-cb accent-yt-red flex-shrink-0"
            data-url="${Utils.escapeHtml(v.url)}"
            data-title="${Utils.escapeHtml(v.title)}"
            data-thumb="${Utils.escapeHtml(v.thumbnail || '')}">
          <img src="${Utils.escapeHtml(v.thumbnail || '')}" class="w-20 h-12 object-cover rounded flex-shrink-0 ${v.thumbnail ? '' : 'hidden'}" alt="">
          <div class="min-w-0 flex-1">
            <p class="text-sm truncate">${Utils.escapeHtml(v.title)}</p>
            <p class="text-xs text-gray-500">${Utils.escapeHtml(v.channel)} ${Utils.formatDuration(v.duration)}</p>
          </div>
        `;
        div.classList.add('cursor-pointer');
        div.addEventListener('click', (e) => {
          if (e.target.tagName !== 'INPUT') {
            const cb = div.querySelector('.multi-cb');
            cb.checked = !cb.checked;
            this._updateMultiBtn();
          }
        });
        div.querySelector('.multi-cb').addEventListener('change', () => this._updateMultiBtn());
      } else {
        div.innerHTML = `
          <span class="text-gray-600 flex-shrink-0">-</span>
          <div class="min-w-0 flex-1">
            <p class="text-sm truncate text-gray-500">${Utils.escapeHtml(item.url)}</p>
            <p class="text-xs text-red-400">${Utils.escapeHtml(item.error || 'Failed')}</p>
          </div>
        `;
      }

      this.els.multiUrlItems.appendChild(div);
    }
    this._updateMultiBtn();
  },

  _updateMultiBtn() {
    const cbs = this.els.multiUrlItems.querySelectorAll('.multi-cb');
    const checked = this.els.multiUrlItems.querySelectorAll('.multi-cb:checked');
    this.els.multiSelectAllCb.checked = cbs.length > 0 && checked.length === cbs.length;
    this.els.multiSelectAllCb.indeterminate = checked.length > 0 && checked.length < cbs.length;
    this.els.multiDownloadBtn.textContent = `Download Selected (${checked.length})`;
    this.els.multiDownloadBtn.disabled = checked.length === 0;
  },

  getSelectedMultiItems() {
    const checked = this.els.multiUrlItems.querySelectorAll('.multi-cb:checked');
    return [...checked].map((cb) => ({
      url: cb.dataset.url,
      title: cb.dataset.title,
      thumbnail: cb.dataset.thumb || null,
    }));
  },

  toggleMultiSelectAll(checked) {
    const cbs = this.els.multiUrlItems.querySelectorAll('.multi-cb');
    cbs.forEach((cb) => (cb.checked = checked));
    this._updateMultiBtn();
  },

  // ── Playlist Panel ──────────────────────────────────────

  showPlaylist(playlist) {
    this.els.playlistSection.classList.remove('hidden');
    this.els.playlistTitle.textContent = playlist.title;
    this.els.playlistCount.textContent = `${playlist.count} videos`;
    this.els.selectAllCb.checked = true;

    this.els.playlistItems.innerHTML = '';
    for (const entry of playlist.entries) {
      const div = document.createElement('div');
      div.className = 'playlist-item flex items-center gap-3 p-3 cursor-pointer';
      div.innerHTML = `
        <input type="checkbox" checked class="playlist-cb accent-yt-red flex-shrink-0" data-url="${Utils.escapeHtml(entry.url)}" data-title="${Utils.escapeHtml(entry.title)}" data-thumb="${Utils.escapeHtml(entry.thumbnail || '')}">
        <img src="${Utils.escapeHtml(entry.thumbnail || '')}" class="w-20 h-12 object-cover rounded flex-shrink-0 ${entry.thumbnail ? '' : 'hidden'}" alt="">
        <div class="min-w-0 flex-1">
          <p class="text-sm truncate">${Utils.escapeHtml(entry.title)}</p>
          <p class="text-xs text-gray-500">${Utils.formatDuration(entry.duration)}</p>
        </div>
      `;
      div.addEventListener('click', (e) => {
        if (e.target.tagName !== 'INPUT') {
          const cb = div.querySelector('.playlist-cb');
          cb.checked = !cb.checked;
          this._updatePlaylistBtn();
        }
      });
      div.querySelector('.playlist-cb').addEventListener('change', () => this._updatePlaylistBtn());
      this.els.playlistItems.appendChild(div);
    }
    this._updatePlaylistBtn();
  },

  _updatePlaylistBtn() {
    const cbs = this.els.playlistItems.querySelectorAll('.playlist-cb');
    const checked = this.els.playlistItems.querySelectorAll('.playlist-cb:checked');
    this.els.selectAllCb.checked = checked.length === cbs.length;
    this.els.selectAllCb.indeterminate = checked.length > 0 && checked.length < cbs.length;
    this.els.playlistDownloadBtn.textContent = `Download Selected (${checked.length})`;
    this.els.playlistDownloadBtn.disabled = checked.length === 0;
  },

  getSelectedPlaylistItems() {
    const checked = this.els.playlistItems.querySelectorAll('.playlist-cb:checked');
    return [...checked].map((cb) => ({
      url: cb.dataset.url,
      title: cb.dataset.title,
      thumbnail: cb.dataset.thumb || null,
    }));
  },

  toggleSelectAll(checked) {
    const cbs = this.els.playlistItems.querySelectorAll('.playlist-cb');
    cbs.forEach((cb) => (cb.checked = checked));
    this._updatePlaylistBtn();
  },

  // ── Downloads Panel ─────────────────────────────────────

  showDownloadsSection() {
    this.els.downloadsSection.classList.remove('hidden');
  },

  updateBatchProgress(data) {
    this.els.batchProgress.classList.remove('hidden');
    this.els.batchProgressBar.style.width = `${data.percent}%`;
    this.els.batchProgressText.textContent = `${data.completed} / ${data.total} completed`;
    this.els.batchProgressPct.textContent = `${data.percent}%`;
  },

  hideBatchProgress() {
    this.els.batchProgress.classList.add('hidden');
  },

  addDownloadCard(dl) {
    this.showDownloadsSection();
    const existing = document.getElementById(`dl-${dl.id}`);
    if (existing) {
      this._smartUpdateCard(existing, dl);
      return;
    }
    const card = document.createElement('div');
    card.id = `dl-${dl.id}`;
    card.className = 'download-card bg-yt-card rounded-lg p-4 border border-yt-border';
    card.innerHTML = this._renderDownloadCard(dl);
    this._bindCardActions(card, dl);
    this.els.downloadsList.prepend(card);
    this._cardCache.set(dl.id, { status: dl.status, percent: Math.round(dl.percent || 0) });
  },

  updateDownloadCard(dl) {
    const card = document.getElementById(`dl-${dl.id}`);
    if (!card) {
      this.addDownloadCard(dl);
      return;
    }
    this._smartUpdateCard(card, dl);
  },

  _smartUpdateCard(card, dl) {
    const percent = Math.round(dl.percent || 0);
    const cached = this._cardCache.get(dl.id);
    if (cached && cached.status === dl.status && dl.status === 'downloading') {
      const bar = card.querySelector('.progress-bar');
      if (bar) bar.style.width = `${percent}%`;
      const statusEl = card.querySelector('[class*="status-"]');
      if (statusEl) {
        let text = `${percent}%`;
        if (dl.speed) text += ` \u2022 ${dl.speed}`;
        if (dl.eta && dl.eta !== 'Unknown') text += ` \u2022 ETA ${dl.eta}`;
        statusEl.textContent = text;
      }
      cached.percent = percent;
    } else {
      card.innerHTML = this._renderDownloadCard(dl);
      this._bindCardActions(card, dl);
      this._cardCache.set(dl.id, { status: dl.status, percent });
    }
  },

  _bindCardActions(card, dl) {
    const cancelBtn = card.querySelector('.cancel-action');
    if (cancelBtn) cancelBtn.addEventListener('click', () => App.cancelDownload(dl.id));
    const retryBtn = card.querySelector('.retry-action');
    if (retryBtn) retryBtn.addEventListener('click', () => App.retryDownload(dl.id));
  },

  showZipButton(batchId) {
    this.els.zipBtn.classList.remove('hidden');
    this.els.zipBtn.onclick = () => {
      window.location.href = API.getZipUrl(batchId);
    };
  },

  _renderDownloadCard(dl) {
    const percent = Math.round(dl.percent || 0);
    const statusClass = `status-${dl.status}`;

    let actions = '';
    if (dl.status === 'completed') {
      actions = `
        <a href="${API.getFileUrl(dl.id)}" class="bg-green-600 hover:bg-green-700 text-white text-xs px-3 py-1.5 rounded transition inline-block">
          Save File
        </a>`;
      // Subtitle download links
      if (dl.hasSubtitles && dl.subtitleFiles && dl.subtitleFiles.length > 0) {
        for (const sub of dl.subtitleFiles) {
          actions += `
            <a href="${API.getSubtitleUrl(dl.id, sub.lang)}" class="bg-blue-600 hover:bg-blue-700 text-white text-xs px-2 py-1.5 rounded transition inline-block ml-1" title="${Utils.escapeHtml(sub.filename)}">
              SUB (${Utils.escapeHtml(sub.lang)})
            </a>`;
        }
      }
    } else if (dl.status === 'downloading' || dl.status === 'queued') {
      actions = `
        <button class="cancel-action bg-gray-600 hover:bg-gray-700 text-white text-xs px-3 py-1.5 rounded transition">
          Cancel
        </button>`;
    } else if (dl.status === 'error') {
      actions = `
        <button class="retry-action bg-yellow-600 hover:bg-yellow-700 text-white text-xs px-3 py-1.5 rounded transition">
          Retry
        </button>`;
    }

    let statusText = dl.status.charAt(0).toUpperCase() + dl.status.slice(1);
    if (dl.status === 'downloading') {
      statusText = `${percent}%`;
      if (dl.speed) statusText += ` \u2022 ${dl.speed}`;
      if (dl.eta && dl.eta !== 'Unknown') statusText += ` \u2022 ETA ${dl.eta}`;
    }
    if (dl.status === 'error' && dl.error) statusText = dl.error;
    if (dl.status === 'queued' && dl.retries > 0) statusText = `Retrying (attempt ${dl.retries + 1})`;

    return `
      <div class="flex items-center gap-3">
        ${dl.thumbnail ? `<img src="${Utils.escapeHtml(dl.thumbnail)}" class="w-16 h-10 object-cover rounded flex-shrink-0" alt="">` : ''}
        <div class="flex-1 min-w-0">
          <p class="text-sm truncate">${Utils.escapeHtml(dl.title)}</p>
          <p class="text-xs ${statusClass} mt-0.5">${Utils.escapeHtml(statusText)}</p>
          ${dl.status === 'downloading' || dl.status === 'queued' ? `
            <div class="w-full bg-yt-hover rounded-full h-1.5 mt-2">
              <div class="progress-bar bg-yt-red h-1.5 rounded-full" style="width: ${percent}%"></div>
            </div>
          ` : ''}
        </div>
        <div class="flex-shrink-0">${actions}</div>
      </div>
    `;
  },
};

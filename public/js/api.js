const API = {
  async fetchInfo(url) {
    const res = await fetch('/api/info', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return res.json();
  },

  async fetchInfoBatch(urls) {
    const res = await fetch('/api/info/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urls }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return res.json();
  },

  async startDownload(items) {
    const res = await fetch('/api/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return res.json();
  },

  async cancelDownload(id) {
    await fetch(`/api/download/${id}`, { method: 'DELETE' });
  },

  async retryDownload(id) {
    const res = await fetch(`/api/download/${id}/retry`, { method: 'POST' });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Retry failed');
    }
  },

  getFileUrl(id) {
    return `/api/download/${id}/file`;
  },

  getThumbnailUrl(id) {
    return `/api/download/${id}/thumbnail`;
  },

  getSubtitleUrl(id, lang) {
    return `/api/download/${id}/subtitle/${encodeURIComponent(lang)}`;
  },

  getZipUrl(batchId) {
    return `/api/batch/${batchId}/zip`;
  },

  async getSettings() {
    const res = await fetch('/api/settings');
    return res.json();
  },

  async saveSettings(settings) {
    const res = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    });
    return res.json();
  },

  async getYtdlpVersion() {
    const res = await fetch('/api/ytdlp/version');
    return res.json();
  },

  async updateYtdlp() {
    const res = await fetch('/api/ytdlp/update', { method: 'POST' });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Update failed');
    }
    return res.json();
  },
};

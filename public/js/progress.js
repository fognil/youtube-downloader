const Progress = {
  sources: new Map(),

  subscribe(batchId, onUpdate, { onBatch, onDone } = {}) {
    if (this.sources.has(batchId)) return;

    const es = new EventSource(`/api/progress/${batchId}`);

    es.onmessage = (e) => {
      try {
        const dl = JSON.parse(e.data);
        onUpdate(dl);
      } catch { /* ignore parse errors */ }
    };

    // Batch progress summary
    es.addEventListener('batch', (e) => {
      if (onBatch) {
        try { onBatch(JSON.parse(e.data)); } catch { /* ignore */ }
      }
    });

    es.addEventListener('done', () => {
      if (onDone) onDone(batchId);
      this.unsubscribe(batchId);
    });

    es.onerror = () => {
      if (es.readyState === EventSource.CLOSED) {
        this.sources.delete(batchId);
      }
    };

    this.sources.set(batchId, es);
  },

  unsubscribe(batchId) {
    const es = this.sources.get(batchId);
    if (es) {
      es.close();
      this.sources.delete(batchId);
    }
  },

  unsubscribeAll() {
    for (const [, es] of this.sources) {
      es.close();
    }
    this.sources.clear();
  },
};

window.addEventListener('beforeunload', () => Progress.unsubscribeAll());

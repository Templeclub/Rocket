// Magasin Netlify Blobs en mémoire, pour les tests des fonctions.
export function memoryStore() {
  const data = new Map<string, { value: string; metadata: Record<string, unknown> }>();
  return {
    data,
    async list({ prefix = '' }: { prefix?: string } = {}) {
      return { blobs: [...data.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
    },
    async getMetadata(key: string) {
      const v = data.get(key);
      return v ? { metadata: v.metadata } : null;
    },
    async get(key: string, opts: { type?: 'text' | 'json' } = {}) {
      const v = data.get(key);
      if (!v) return null;
      return opts.type === 'json' ? JSON.parse(v.value) : v.value;
    },
    async set(key: string, value: string, opts: { metadata?: Record<string, unknown> } = {}) {
      data.set(key, { value, metadata: opts.metadata ?? {} });
    },
    async setJSON(key: string, value: unknown) {
      data.set(key, { value: JSON.stringify(value), metadata: {} });
    },
    async delete(key: string) {
      data.delete(key);
    },
  };
}

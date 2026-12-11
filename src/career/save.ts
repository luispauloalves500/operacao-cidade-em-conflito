/** CP06 · Save versionado (GDD §06): IndexedDB com fallback para localStorage (e memória), backup do save anterior,
 *  migração do loadout antigo (occ_loadout, v1) e exportar/importar JSON validado. Falha de gravação não apaga o backup. */
import { type Career, migrate, newCareer, CAREER_VERSION, SaveError, exportCareer, importCareer } from './career';

export interface KV { readonly kind: 'indexeddb' | 'localstorage' | 'memoria'; get(k: string): Promise<string | null>; set(k: string, v: string): Promise<void>; del(k: string): Promise<void>; }
export const KEY = 'career', BACKUP = 'career_bak', LEGACY_LOADOUT = 'occ_loadout';

export class MemoryKV implements KV {
  readonly kind = 'memoria' as const; data = new Map<string, string>(); failWrites = false;
  async get(k: string) { return this.data.get(k) ?? null; }
  async set(k: string, v: string) { if (this.failWrites) throw new Error('cota excedida'); this.data.set(k, v); }
  async del(k: string) { this.data.delete(k); }
}
export class LocalKV implements KV {
  readonly kind = 'localstorage' as const; constructor(private ls: Storage, private prefix = 'occ_') {}
  async get(k: string) { return this.ls.getItem(this.prefix + k); }
  async set(k: string, v: string) { this.ls.setItem(this.prefix + k, v); }
  async del(k: string) { this.ls.removeItem(this.prefix + k); }
}
export class IdbKV implements KV {
  readonly kind = 'indexeddb' as const; private constructor(private db: IDBDatabase) {}
  static open(name = 'occ', idb: IDBFactory | undefined = globalThis.indexedDB): Promise<IdbKV> {
    return new Promise((res, rej) => {
      if (!idb) { rej(new Error('sem IndexedDB')); return; }
      const rq = idb.open(name, 1); rq.onupgradeneeded = () => { rq.result.createObjectStore('kv'); };
      rq.onsuccess = () => res(new IdbKV(rq.result)); rq.onerror = () => rej(rq.error); rq.onblocked = () => rej(new Error('bloqueado'));
    });
  }
  private tx<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return new Promise((res, rej) => { const t = this.db.transaction('kv', mode); const r = f(t.objectStore('kv')); t.oncomplete = () => res(r.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
  }
  async get(k: string) { const v = await this.tx('readonly', (s) => s.get(k)); return typeof v === 'string' ? v : null; }
  async set(k: string, v: string) { await this.tx('readwrite', (s) => s.put(v, k)); }
  async del(k: string) { await this.tx('readwrite', (s) => s.delete(k)); }
}
/** Abre o melhor armazenamento disponível: IndexedDB → localStorage → memória. */
export async function openKV(): Promise<KV> {
  try { return await Promise.race([IdbKV.open(), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 2500))]); } catch { /* fallback */ }
  try { const ls = globalThis.localStorage; ls.setItem('occ_probe', '1'); ls.removeItem('occ_probe'); return new LocalKV(ls); } catch { /* fallback */ }
  return new MemoryKV();
}

export interface LoadResult { career: Career | null; source: 'save' | 'backup' | 'migrado' | 'nenhum'; error?: string; }
export class SaveManager {
  lastError = ''; lastSaved = 0; writes = 0;
  constructor(readonly kv: KV, private legacy: Pick<Storage, 'getItem'> | null = globalThis.localStorage ?? null) {}
  /** Lê o save; se corrompido usa o backup; se não houver, migra o loadout antigo (v1) do localStorage. */
  async load(now = Date.now()): Promise<LoadResult> {
    let err = '';
    for (const [k, src] of [[KEY, 'save'], [BACKUP, 'backup']] as const) {
      const s = await this.kv.get(k).catch(() => null); if (!s) continue;
      try { return { career: migrate(JSON.parse(s), now), source: src, error: err || undefined }; } catch (e) { err = `Save ${src === 'save' ? 'principal' : 'reserva'} inválido: ${(e as Error).message}`; }
    }
    const old = (() => { try { return this.legacy?.getItem(LEGACY_LOADOUT) ?? null; } catch { return null; } })();
    if (old) { try { const c = migrate({ schemaVersion: 1, ...JSON.parse(old) }, now); return { career: c, source: 'migrado', error: err || undefined }; } catch { /* ignora */ } }
    return { career: null, source: 'nenhum', error: err || undefined };
  }
  async hasSave(): Promise<boolean> { return !!(await this.kv.get(KEY).catch(() => null)) || !!(await this.kv.get(BACKUP).catch(() => null)); }
  /** Grava: o save atual vira backup antes; se a gravação falhar, o backup fica intacto e o erro é informado. */
  async save(c: Career, now = Date.now()): Promise<boolean> {
    c.updated = now; c.saves++; c.schemaVersion = CAREER_VERSION; const json = JSON.stringify(c);
    try {
      const prev = await this.kv.get(KEY); if (prev) await this.kv.set(BACKUP, prev);
      await this.kv.set(KEY, json); this.lastError = ''; this.lastSaved = now; this.writes++; return true;
    } catch (e) { c.saves--; this.lastError = `Falha ao salvar (${(e as Error).message || 'erro'}) — o save anterior foi mantido`; return false; }
  }
  async wipe(): Promise<void> { await this.kv.del(KEY).catch(() => {}); await this.kv.del(BACKUP).catch(() => {}); }
  exportJSON(c: Career): string { return exportCareer(c); }
  /** Importa e grava; lança SaveError com a mensagem se o arquivo não for válido (o save atual não é tocado). */
  async importJSON(json: string, now = Date.now()): Promise<Career> { const c = importCareer(json, now); await this.save(c, now); return c; }
}
export { newCareer, SaveError };

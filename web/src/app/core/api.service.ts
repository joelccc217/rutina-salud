import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';

interface Op { id: number; method: string; url: string; body?: unknown }

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/**
 * Acceso a la API con modo sin conexión:
 * - getCached(): usa la red y guarda copia; sin señal devuelve la copia.
 * - queue(): guarda el cambio en una cola local y lo envía cuando haya conexión (orden garantizado).
 */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private router = inject(Router);
  readonly pending = signal(this.outbox().length);
  readonly online = signal(navigator.onLine);
  private flushing: Promise<void> | null = null;

  constructor() {
    window.addEventListener('online', () => { this.online.set(true); this.flush(); });
    window.addEventListener('offline', () => this.online.set(false));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') this.flush(); });
    setInterval(() => this.flush(), 30000);
  }

  async req<T = any>(method: string, url: string, body?: unknown): Promise<T> {
    const init: RequestInit = { method, credentials: 'same-origin', headers: {} };
    if (body instanceof FormData) init.body = body;
    else if (body !== undefined) { init.body = JSON.stringify(body); (init.headers as any)['Content-Type'] = 'application/json'; }
    const r = await fetch(url, init);
    if (r.status === 401 && !url.endsWith('/login')) { this.router.navigateByUrl('/login'); throw new ApiError(401, 'Sesión expirada'); }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new ApiError(r.status, data.error || 'Error');
    this.online.set(true);
    return data as T;
  }
  get<T = any>(url: string) { return this.req<T>('GET', url); }
  post<T = any>(url: string, body?: unknown) { return this.req<T>('POST', url, body); }
  put<T = any>(url: string, body?: unknown) { return this.req<T>('PUT', url, body); }
  del<T = any>(url: string) { return this.req<T>('DELETE', url); }

  cached<T>(url: string): T | null {
    try { const v = localStorage.getItem('cache:' + url); return v ? JSON.parse(v) : null; } catch { return null; }
  }
  setCache(url: string, data: unknown) {
    try { localStorage.setItem('cache:' + url, JSON.stringify(data)); } catch { /* lleno */ }
  }
  /** Red primero; si falla por conexión, devuelve la copia local. */
  async getCached<T>(url: string): Promise<T | null> {
    try { const d = await this.get<T>(url); this.setCache(url, d); return d; }
    catch (e) { if (e instanceof ApiError) throw e; this.online.set(false); return this.cached<T>(url); }
  }

  private outbox(): Op[] { try { return JSON.parse(localStorage.getItem('outbox') || '[]'); } catch { return []; } }
  private saveOutbox(o: Op[]) { localStorage.setItem('outbox', JSON.stringify(o)); this.pending.set(o.length); }

  queue(method: string, url: string, body?: unknown) {
    const o = this.outbox();
    o.push({ id: Date.now() + Math.random(), method, url, body });
    this.saveOutbox(o);
    this.flush();
  }

  flush(): Promise<void> {
    if (!this.flushing) this.flushing = this.doFlush().finally(() => (this.flushing = null));
    return this.flushing;
  }
  private async doFlush() {
    for (;;) {
      const o = this.outbox();
      if (!o.length) return;
      const op = o[0];
      try { await this.req(op.method, op.url, op.body); }
      catch (e) {
        if (!(e instanceof ApiError)) { this.online.set(false); return; }  // sin conexión: reintenta luego
        if (e.status === 401 || e.status >= 500) return;                   // sesión o servidor: reintenta luego
        console.warn('Cambio descartado por el servidor', op, e.message);  // 4xx: dato inválido
      }
      this.saveOutbox(this.outbox().filter(x => x.id !== op.id));
    }
  }
}

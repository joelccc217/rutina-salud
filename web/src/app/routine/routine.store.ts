import { Injectable, computed, inject, signal } from '@angular/core';
import { ApiService } from '../core/api.service';
import { TimerService } from '../core/timer.service';
import { ToastService } from '../core/toast.service';
import { itemsOfDay, totalSets, findItem, Day } from './routine.data';
import { resolveItem } from './swaps';
import { localDate, weekKey, fmtNum, hasVal, pad } from '../core/util';

export interface LogEntry {
  k: string; t: string; date: string; time: string; day: string; exId: string; ex: string; set: number;
  kg: number | null; reps: number | null; rpe?: number | null;
}

/** Lo que muestra la pantalla de descanso: la serie recién hecha, la que sigue y el avance del día. */
export interface RestCtx {
  run: number; id: string; n: number; total: number;
  next: { id: string; n: number; total: number } | null;
  exNo: number; exCount: number; dayIdx: number;
}
export interface Draft { kg: string; reps: number | null }

export const SETS_URL = '/api/sets';

/** Rango de repeticiones de "4 × 8-10" → [8, 10]. */
export function repRangeOf(sets: string): [number, number] | null {
  const m = String(sets).match(/×\s*(\d+)(?:\s*-\s*(\d+))?/);
  return m ? [+m[1], m[2] ? +m[2] : +m[1]] : null;
}
/** 1RM estimado (Epley). Solo es fiable hasta ~12 repeticiones; se usa para comparar, no para cargar al máximo. */
export const e1rm = (kg: number | null, reps: number | null) => (kg && reps ? kg * (1 + Math.min(reps, 15) / 30) : 0);

export interface Session { date: string; sets: LogEntry[]; topKg: number; best1rm: number; volume: number }
export interface Records { maxKg: number; best1rm: number; maxVolume: number; maxReps: number }
export interface Advice { kg: number | null; text: string; up: boolean }

/** Estado de las series registradas, compartido por la vista de rutina y el modo entrenamiento. */
@Injectable({ providedIn: 'root' })
export class RoutineStore {
  private api = inject(ApiService);
  private toast = inject(ToastService);
  private timer = inject(TimerService);

  readonly log = signal<LogEntry[]>(this.api.cached<LogEntry[]>(SETS_URL) || []);
  readonly week = weekKey();
  /** Valores en edición de la próxima serie de cada ejercicio (los comparten el modo entrenamiento y el descanso). */
  readonly draft = signal<Record<string, Draft>>({});
  readonly rest = signal<RestCtx | null>(null);
  private putTimers = new Map<string, any>();
  /** Series de la semana actual: { exId: [entrada | null, ...] } */
  readonly setData = computed(() => {
    const out: Record<string, (LogEntry | null)[]> = {};
    for (const e of this.log()) {
      if (!e.k.startsWith(this.week + '|')) continue;
      (out[e.exId] = out[e.exId] || [])[e.set - 1] = e;
    }
    return out;
  });

  async load() {
    await this.api.flush();
    if (this.api.pending() > 0) return; // hay cambios locales sin subir: no pisarlos
    const data = await this.api.getCached<LogEntry[]>(SETS_URL).catch(() => null);
    if (data) this.log.set(data);
  }
  commit(next: LogEntry[]) { this.log.set(next); this.api.setCache(SETS_URL, next); }

  doneCount(id: string) { return (this.setData()[id] || []).filter(Boolean).length; }
  entry(id: string, n: number) { return (this.setData()[id] || [])[n - 1] || null; }
  /** Primera serie sin registrar (1..total), o 0 si ya están todas. */
  nextSet(id: string, total: number) {
    for (let n = 1; n <= total; n++) if (!this.entry(id, n)) return n;
    return 0;
  }
  dayProgress(d: Day) {
    let done = 0, total = 0;
    itemsOfDay(d).forEach(i => { const t = totalSets(i); total += t; done += Math.min(this.doneCount(i.id), t); });
    return { done, total };
  }
  isComplete(d: Day) { const p = this.dayProgress(d); return p.total > 0 && p.done >= p.total; }
  fmtSet(e: { kg: number | null; reps: number | null }) {
    if (hasVal(e.kg) && hasVal(e.reps)) return `${fmtNum(e.kg!)}×${e.reps}`;
    if (hasVal(e.kg)) return `${fmtNum(e.kg!)}kg`;
    if (hasVal(e.reps)) return `×${e.reps}`;
    return '✓';
  }
  lastSession(id: string) {
    const today = localDate();
    const past = this.log().filter(e => e.exId === id && e.date < today);
    if (!past.length) return null;
    const date = past.reduce((m, e) => (e.date > m ? e.date : m), '');
    return { date, sets: past.filter(e => e.date === date).sort((a, b) => a.set - b.set) };
  }
  lastWeight(id: string) {
    const w = this.log().filter(e => e.exId === id && hasVal(e.kg)).sort((a, b) => (a.t < b.t ? -1 : 1)).pop();
    return w ? w.kg : null;
  }
  /** Sesiones pasadas y de hoy de un ejercicio, de la más antigua a la más reciente. */
  sessions(id: string): Session[] {
    const by = new Map<string, LogEntry[]>();
    for (const e of this.log()) if (e.exId === id) (by.get(e.date) || by.set(e.date, []).get(e.date)!).push(e);
    return [...by.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, sets]) => ({
      date, sets: sets.sort((a, b) => a.set - b.set),
      topKg: Math.max(0, ...sets.map(x => x.kg || 0)),
      best1rm: Math.max(0, ...sets.map(x => e1rm(x.kg, x.reps))),
      volume: sets.reduce((v, x) => v + (x.kg || 0) * (x.reps || 0), 0),
    }));
  }
  records(id: string, exceptKey?: string): Records {
    const es = this.log().filter(e => e.exId === id && e.k !== exceptKey);
    const vol = new Map<string, number>();
    es.forEach(e => vol.set(e.date, (vol.get(e.date) || 0) + (e.kg || 0) * (e.reps || 0)));
    return {
      maxKg: Math.max(0, ...es.map(e => e.kg || 0)),
      best1rm: Math.max(0, ...es.map(e => e1rm(e.kg, e.reps))),
      maxVolume: Math.max(0, ...vol.values()),
      maxReps: Math.max(0, ...es.map(e => e.reps || 0)),
    };
  }
  /** Doble progresión: si en la última sesión todas las series llegaron al tope del rango, sube el peso. */
  advice(id: string): Advice | null {
    const f = findItem(id); if (!f) return null;
    const item = f.item, range = repRangeOf(item.sets), last = this.lastSession(id);
    if (!range || !last || item.simple) return null;
    const total = totalSets(item);
    const sets = last.sets.filter(s => s.reps != null);
    if (!sets.length) return null;
    const kg = Math.max(0, ...sets.map(s => s.kg || 0)) || null;
    const top = sets.filter(s => (s.kg || 0) === (kg || 0));
    const allTop = sets.length >= total && top.every(s => (s.reps || 0) >= range[1]);
    const below = top.some(s => (s.reps || 0) < range[0]);
    const step = parseFloat(localStorage.getItem('fit_kg_step') || '') || 2.5;
    if (item.bw || !kg) {
      return allTop ? { kg: null, text: `Llegaste a ${range[1]} reps en todas: agrega 1–2 reps o un poco de carga.`, up: true } : null;
    }
    if (allTop) return { kg: +(kg + step).toFixed(2), text: `Hiciste ${range[1]}+ reps en todas las series con ${kg} kg: sube a ${+(kg + step).toFixed(2)} kg.`, up: true };
    if (below) return { kg, text: `Quedaste debajo de ${range[0]} reps con ${kg} kg: mantén el peso y busca el rango.`, up: false };
    return { kg, text: `Mantén ${kg} kg hasta hacer ${range[1]} reps en todas las series.`, up: false };
  }

  /** Valores sugeridos para la serie n: lo ya guardado, la serie anterior de hoy o la sesión pasada. */
  suggest(id: string, n: number): { kg: number | null; reps: number | null } {
    const existing = this.entry(id, n);
    if (existing) return { kg: existing.kg, reps: existing.reps };
    const prev = (this.setData()[id] || []).slice(0, n - 1).filter(Boolean).pop();
    const last = this.lastSession(id);
    const lastSet = last && (last.sets[n - 1] || last.sets[last.sets.length - 1]);
    const src = prev || lastSet;
    const lw = this.lastWeight(id);
    const adv = !prev ? this.advice(id) : null;
    return {
      kg: adv?.up && adv.kg != null ? adv.kg : src && hasVal(src.kg) ? src.kg : hasVal(lw) ? lw : null,
      reps: src && hasVal(src.reps) ? src.reps : null,
    };
  }

  /** Prepara (o rehace con force) los valores sugeridos de la serie n. */
  ensureDraft(id: string, n: number, force = false) {
    if (this.draft()[id] && !force) return;
    const sg = this.suggest(id, n);
    const range = repRangeOf(findItem(id)?.item.sets || '');
    this.draft.update(d => ({ ...d, [id]: { kg: hasVal(sg.kg) ? String(sg.kg) : '', reps: hasVal(sg.reps) ? sg.reps : range ? range[0] : null } }));
  }
  setDraft(id: string, patch: Partial<Draft>) {
    this.draft.update(d => ({ ...d, [id]: { ...(d[id] || { kg: '', reps: null }), ...patch } }));
  }

  /** Corrige una serie ya guardada (peso, reps o RPE) sin avisos; sube el cambio al servidor tras una pausa. */
  updateSet(id: string, n: number, patch: Partial<Pick<LogEntry, 'kg' | 'reps' | 'rpe'>>) {
    const e = this.entry(id, n); if (!e) return;
    const next = { ...e, ...patch };
    this.commit(this.log().map(x => (x.k === e.k ? next : x)));
    clearTimeout(this.putTimers.get(e.k));
    this.putTimers.set(e.k, setTimeout(() => { this.putTimers.delete(e.k); const cur = this.log().find(x => x.k === e.k); if (cur) this.api.queue('PUT', SETS_URL, cur); }, 800));
  }

  /** Qué toca después de la serie n: en biserie alterna A/B; si no, la siguiente serie o el siguiente ejercicio pendiente. */
  private nextAfter(day: Day, id: string): RestCtx['next'] {
    const pend = (it: { id: string }, tot: number) => (tot > 0 ? this.nextSet(it.id, tot) : 0);
    const blk = day.blocks.find(b => b.biserie && b.items!.some(x => resolveItem(x).id === id));
    if (blk) {
      let best: RestCtx['next'] = null;
      for (const it of blk.items!.map(resolveItem)) {
        const tot = totalSets(it), k = pend(it, tot);
        if (k && (!best || k < best.n)) best = { id: it.id, n: k, total: tot };
      }
      if (best) return best;
    } else {
      const f = findItem(id); const tot = f ? totalSets(f.item) : 0; const k = pend({ id }, tot);
      if (k) return { id, n: k, total: tot };
    }
    const items = itemsOfDay(day), i = items.findIndex(x => x.id === id);
    for (const it of [...items.slice(i + 1), ...items.slice(0, Math.max(0, i))]) {
      const tot = totalSets(it), k = pend(it, tot);
      if (k) return { id: it.id, n: k, total: tot };
    }
    return null;
  }

  saveSet(id: string, n: number, data: { kg: number | null; reps: number | null }, startRest: boolean) {
    const f = findItem(id)!; const item = f.item;
    const now = new Date();
    const k = `${this.week}|${id}|${n}`;
    const entry: LogEntry = {
      k, t: now.toISOString(), date: localDate(now), time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
      day: `${f.day.day} ${f.day.title}`, exId: id, ex: item.name, set: n, kg: data.kg, reps: data.reps, rpe: this.entry(id, n)?.rpe ?? null,
    };
    const before = this.records(id, k);
    const hadHistory = this.log().some(e => e.exId === id && e.k !== k && e.date < entry.date);
    this.commit([...this.log().filter(e => e.k !== k), entry]);
    this.api.queue('PUT', SETS_URL, entry);
    const pr = hadHistory && hasVal(data.kg) && hasVal(data.reps)
      ? (data.kg! > before.maxKg ? `¡Récord de peso! ${fmtNum(data.kg!)} kg` : e1rm(data.kg, data.reps) > before.best1rm + 0.01 ? `¡Récord! ${fmtNum(data.kg!)}×${data.reps} (mejor 1RM estimado)` : '')
      : '';
    if (this.isComplete(f.day)) this.toast.say(pr ? pr + ' · ¡Día completado!' : '¡Día completado!');
    else if (pr) this.toast.say(pr);
    if (startRest && item.rest > 0) {
      const tot = totalSets(item);
      const next = this.nextAfter(f.day, id);
      const nf = next && findItem(next.id);
      const sub = !next ? 'Día completo ✓' : next.id === id ? `Siguiente: serie ${next.n} de ${next.total}` : `Siguiente: ${nf?.item.num}. ${nf?.item.name} · serie ${next.n}`;
      if (next) this.ensureDraft(next.id, next.n, next.id === id);
      const items = itemsOfDay(f.day).filter(x => totalSets(x) > 0);
      this.timer.start(item.rest, `${item.num}. ${item.name}`, sub);
      this.rest.set({ run: this.timer.run(), id, n, total: tot, next, exNo: items.findIndex(x => x.id === id) + 1, exCount: items.length, dayIdx: f.dayIdx });
    } else if (navigator.vibrate) navigator.vibrate(30);
  }
  removeSet(id: string, n: number) {
    const k = `${this.week}|${id}|${n}`;
    this.commit(this.log().filter(e => e.k !== k));
    this.api.queue('POST', '/api/sets/delete', { keys: [k] });
  }
}

import { Injectable, computed, inject, signal } from '@angular/core';
import { ApiService } from '../core/api.service';
import { TimerService } from '../core/timer.service';
import { ToastService } from '../core/toast.service';
import { itemsOfDay, totalSets, findItem, Day } from './routine.data';
import { localDate, weekKey, fmtNum, hasVal, pad } from '../core/util';

export interface LogEntry {
  k: string; t: string; date: string; time: string; day: string; exId: string; ex: string; set: number;
  kg: number | null; reps: number | null;
}

export const SETS_URL = '/api/sets';

/** Estado de las series registradas, compartido por la vista de rutina y el modo entrenamiento. */
@Injectable({ providedIn: 'root' })
export class RoutineStore {
  private api = inject(ApiService);
  private toast = inject(ToastService);
  private timer = inject(TimerService);

  readonly log = signal<LogEntry[]>(this.api.cached<LogEntry[]>(SETS_URL) || []);
  readonly week = weekKey();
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
  /** Valores sugeridos para la serie n: lo ya guardado, la serie anterior de hoy o la sesión pasada. */
  suggest(id: string, n: number): { kg: number | null; reps: number | null } {
    const existing = this.entry(id, n);
    if (existing) return { kg: existing.kg, reps: existing.reps };
    const prev = (this.setData()[id] || []).slice(0, n - 1).filter(Boolean).pop();
    const last = this.lastSession(id);
    const lastSet = last && (last.sets[n - 1] || last.sets[last.sets.length - 1]);
    const src = prev || lastSet;
    const lw = this.lastWeight(id);
    return {
      kg: src && hasVal(src.kg) ? src.kg : hasVal(lw) ? lw : null,
      reps: src && hasVal(src.reps) ? src.reps : null,
    };
  }

  saveSet(id: string, n: number, data: { kg: number | null; reps: number | null }, startRest: boolean) {
    const f = findItem(id)!; const item = f.item;
    const now = new Date();
    const k = `${this.week}|${id}|${n}`;
    const entry: LogEntry = {
      k, t: now.toISOString(), date: localDate(now), time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
      day: `${f.day.day} ${f.day.title}`, exId: id, ex: item.name, set: n, kg: data.kg, reps: data.reps,
    };
    this.commit([...this.log().filter(e => e.k !== k), entry]);
    this.api.queue('PUT', SETS_URL, entry);
    if (this.isComplete(f.day)) this.toast.say('¡Día completado!');
    if (startRest && item.rest > 0) {
      const tot = totalSets(item);
      this.timer.start(item.rest, `${item.num}. ${item.name}`, n < tot ? `Siguiente: serie ${n + 1} de ${tot}` : 'Ejercicio completo ✓ · pasa al siguiente');
    } else if (navigator.vibrate) navigator.vibrate(30);
  }
  removeSet(id: string, n: number) {
    const k = `${this.week}|${id}|${n}`;
    this.commit(this.log().filter(e => e.k !== k));
    this.api.queue('POST', '/api/sets/delete', { keys: [k] });
  }
}

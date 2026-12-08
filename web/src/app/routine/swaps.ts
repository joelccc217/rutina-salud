import { Injectable, inject, signal } from '@angular/core';
import { ApiService } from '../core/api.service';
import { EXERCISES, Exercise, RELATED, exerciseById, exerciseForRoutine } from '../exercises/exercise.data';
import type { Item } from './routine.data';

/** Un ejercicio de la rutina reemplazado por otro de la biblioteca. sets/rest null = los del original. */
export interface Swap { slot: string; exId: string; sets: string | null; rest: number | null }
export const SWAPS_URL = '/api/routine-swaps';

const toMap = (list: Swap[]) => Object.fromEntries(list.map(s => [s.slot, s])) as Record<string, Swap>;
const cachedSwaps = (): Swap[] => {
  try { return JSON.parse(localStorage.getItem('cache:' + SWAPS_URL) || '[]') || []; } catch { return []; }
};
/**
 * Cambios activos por slot. Es una señal de módulo para que itemsOfDay()/findItem() devuelvan siempre la rutina
 * vigente sin que cada pantalla tenga que pedirla; la carga y el guardado los hace SwapsService.
 */
export const swaps = signal<Record<string, Swap>>(toMap(cachedSwaps()));

/** Slot de un id de ejercicio de la rutina («d1_1» o «d1_1~Leverage_Chest_Press» → «d1_1»). */
export const slotOf = (id: string) => id.split('~')[0];

/** Versión de un ejercicio de la rutina con el ejercicio de la biblioteca indicado (conserva series y descanso salvo override). */
export function swappedItem(orig: Item, ex: Exercise, sw?: Pick<Swap, 'sets' | 'rest'> | null): Item {
  return {
    ...orig, id: `${orig.id}~${ex.id}`, name: ex.name, ref: undefined, tip: ex.safety,
    sets: sw?.sets || orig.sets, rest: sw?.rest ?? orig.rest, bw: !!ex.bw,
    slot: orig.id, origName: orig.name,
  };
}
/** El ejercicio vigente para un ítem de la rutina (el original o el que lo reemplaza). */
export function resolveItem(orig: Item): Item {
  const sw = swaps()[orig.id];
  const ex = sw && exerciseById(sw.exId);
  return ex ? swappedItem(orig, ex, sw) : orig;
}

export interface Suggestion { ex: Exercise; kind: 'equivalente' | 'similar' }
/**
 * Equivalentes de la biblioteca para un ejercicio de la rutina: primero el mismo patrón de movimiento
 * (mismo músculo principal, otro equipo) y luego patrones parecidos. Toda la biblioteca es apta para L5-S1.
 */
export function suggestionsFor(slot: string): Suggestion[] {
  const base = exerciseForRoutine(slot);
  if (!base) return [];
  const current = swaps()[slot]?.exId || base.id;
  const related = RELATED[base.pattern] || [];
  const out: Suggestion[] = [];
  for (const ex of EXERCISES) {
    if (ex.id === current || ex.id === base.id) continue;
    if (ex.pattern === base.pattern) out.push({ ex, kind: 'equivalente' });
  }
  for (const p of related) for (const ex of EXERCISES) {
    if (ex.id !== current && ex.id !== base.id && ex.pattern === p) out.push({ ex, kind: 'similar' });
  }
  return out;
}
/** Cuántos equivalentes directos tiene (para el botón «Cambiar»). */
export const equivalentCount = (slot: string) => suggestionsFor(slot).filter(s => s.kind === 'equivalente').length;

/** Slots de la rutina donde está hoy un ejercicio de la biblioteca (teniendo en cuenta los cambios). */
export function slotsUsing(ex: Exercise): string[] {
  const map = swaps();
  const own = (ex.routine || []).filter(s => !map[s]);
  return [...own, ...Object.values(map).filter(s => s.exId === ex.id).map(s => s.slot)];
}

/** Carga y guarda los cambios de ejercicio (servidor + caché local; sin conexión usa la cola). */
@Injectable({ providedIn: 'root' })
export class SwapsService {
  private api = inject(ApiService);
  private loaded = false;

  async load() {
    if (this.loaded) return;
    await this.api.flush();
    if (this.api.pending() > 0) return; // hay cambios sin subir: no pisarlos
    const d = await this.api.getCached<Swap[]>(SWAPS_URL).catch(() => null);
    if (d) { swaps.set(toMap(d)); this.loaded = true; }
  }
  set(slot: string, exId: string, sets: string | null, rest: number | null) {
    swaps.update(m => ({ ...m, [slot]: { slot, exId, sets, rest } }));
    this.persist(slot, { exId, sets, rest });
  }
  restore(slot: string) {
    swaps.update(m => { const n = { ...m }; delete n[slot]; return n; });
    this.persist(slot, { exId: null });
  }
  private persist(slot: string, body: unknown) {
    this.api.setCache(SWAPS_URL, Object.values(swaps()));
    this.api.queue('PUT', `${SWAPS_URL}/${encodeURIComponent(slot)}`, body);
  }
}

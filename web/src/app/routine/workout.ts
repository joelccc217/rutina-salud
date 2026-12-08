import { Component, ElementRef, OnDestroy, OnInit, computed, effect, inject, input, signal, viewChild, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatMenuModule } from '@angular/material/menu';
import { MatDialog } from '@angular/material/dialog';
import { TimerService } from '../core/timer.service';
import { RoutineStore } from './routine.store';
import { routineData, totalSets, Item, Day } from './routine.data';
import { exerciseForRoutine, imgUrl, Exercise } from '../exercises/exercise.data';
import { openExercise } from '../exercises/open-exercise';
import { SwapsService, resolveItem, slotOf } from './swaps';
import { openSwap } from './swap-dialog';
import { fmtNum, hasVal, parseNum, todayIndex } from '../core/util';

interface Slide {
  kind: 'warmup' | 'item' | 'end';
  item?: Item;
  total?: number;
  ex?: Exercise | null;
  partner?: string;   // id del otro ejercicio de la biserie
  first?: boolean;    // primero de la biserie (A)
  label?: string;
}

/** Rango de repeticiones de "4 × 8-10" → [8, 10]. */
function repRange(sets: string): [number, number] | null {
  const m = String(sets).match(/×\s*(\d+)(?:\s*-\s*(\d+))?/);
  if (!m) return null;
  const lo = +m[1], hi = m[2] ? +m[2] : lo;
  return [lo, hi];
}

const STEP_KEY = 'fit_kg_step';

/** Modo entrenamiento: un ejercicio por pantalla, se desliza con el dedo y se registra con pocos toques. */
@Component({
  selector: 'app-workout',
  imports: [FormsModule, MatButtonModule, MatButtonToggleModule, MatIconModule, MatProgressBarModule, MatMenuModule],
  templateUrl: './workout.html',
})
export class Workout implements OnInit, OnDestroy {
  readonly store = inject(RoutineStore);
  readonly timer = inject(TimerService);
  private router = inject(Router);
  private dialog = inject(MatDialog);
  private track = viewChild.required<ElementRef<HTMLElement>>('track');

  /** Parámetro de ruta: índice del día (0–6). */
  readonly d = input<string>();
  readonly dayIdx = computed(() => { const v = parseInt(this.d() ?? '', 10); return v >= 0 && v <= 6 ? v : todayIndex(); });
  readonly day = computed<Day>(() => routineData[this.dayIdx()]);

  readonly slides = computed<Slide[]>(() => {
    const day = this.day();
    const out: Slide[] = [{ kind: 'warmup' }];
    for (const b of day.blocks) {
      if (b.biserie && b.items) {
        const [a, c] = b.items;
        b.items.map(resolveItem).forEach((it, i) => out.push({
          kind: 'item', item: it, total: totalSets(it), ex: exerciseForRoutine(it.id),
          partner: b.items!.length === 2 ? (i === 0 ? resolveItem(c).id : resolveItem(a).id) : undefined, first: i === 0,
          label: b.label || `Biserie · sin pausa entre ${a.num} y ${c?.num ?? ''}`,
        }));
      } else {
        const it = resolveItem(b as Item);
        out.push({ kind: 'item', item: it, total: totalSets(it), ex: exerciseForRoutine(it.id) });
      }
    }
    out.push({ kind: 'end' });
    return out;
  });
  readonly itemSlides = computed(() => this.slides().filter(s => s.kind === 'item' && s.total! > 0));

  readonly index = signal(0);
  readonly current = computed(() => this.slides()[this.index()]);
  /** Serie seleccionada y valores en edición por ejercicio. */
  readonly sel = signal<Record<string, number>>({});
  readonly draft = signal<Record<string, { kg: string; reps: number | null }>>({});
  readonly kgStep = signal(parseFloat(localStorage.getItem(STEP_KEY) || '') || 2.5);
  readonly frame = signal(0);

  private frameTimer: any;
  private wake: any = null;
  private scrollRaf = 0;

  constructor() {
    // Al cambiar de ejercicio, prepara la serie siguiente con los valores sugeridos.
    effect(() => {
      const s = this.current();
      if (s?.kind === 'item' && s.total) untracked(() => this.ensureDraft(s));
    });
  }

  ngOnInit() {
    document.body.classList.add('focus-mode');
    this.swapsSvc.load();
    this.store.load();
    this.frameTimer = setInterval(() => this.frame.update(f => 1 - f), 1400);
    this.lock();
    document.addEventListener('visibilitychange', this.onVisible);
    // Empieza en el primer ejercicio pendiente si el día ya está empezado.
    queueMicrotask(() => {
      const first = this.slides().findIndex(s => s.kind === 'item' && s.total! > 0 && this.store.nextSet(s.item!.id, s.total!) > 0);
      if (this.store.dayProgress(this.day()).done > 0 && first > 0) this.go(first, false);
    });
  }
  ngOnDestroy() {
    document.body.classList.remove('focus-mode');
    clearInterval(this.frameTimer);
    document.removeEventListener('visibilitychange', this.onVisible);
    try { this.wake?.release(); } catch { /* */ }
  }
  private onVisible = () => { if (document.visibilityState === 'visible') { this.wake = null; this.lock(); } };
  private async lock() { try { if ('wakeLock' in navigator && !this.wake) this.wake = await (navigator as any).wakeLock.request('screen'); } catch { /* */ } }

  /* ---------- Navegación ---------- */
  onScroll() {
    cancelAnimationFrame(this.scrollRaf);
    this.scrollRaf = requestAnimationFrame(() => {
      const el = this.track().nativeElement;
      const i = Math.round(el.scrollLeft / el.clientWidth);
      if (i !== this.index()) this.index.set(i);
    });
  }
  go(i: number, smooth = true) {
    const n = this.slides().length;
    i = Math.max(0, Math.min(n - 1, i));
    const el = this.track().nativeElement;
    el.scrollTo({ left: i * el.clientWidth, behavior: smooth ? 'smooth' : 'instant' as ScrollBehavior });
    this.index.set(i);
  }
  goTo(id: string) { this.go(this.slides().findIndex(s => s.item?.id === id)); }
  exit() { this.router.navigate(['/rutina']); }

  /* ---------- Series ---------- */
  setNo(s: Slide) { return this.sel()[s.item!.id] ?? (this.store.nextSet(s.item!.id, s.total!) || s.total!); }
  isDone(s: Slide) { return s.kind === 'item' && s.total! > 0 && this.store.doneCount(s.item!.id) >= s.total!; }
  setsOf(s: Slide) { return Array.from({ length: s.total! }, (_, i) => i + 1); }
  entry(s: Slide, n: number) { return this.store.entry(s.item!.id, n); }
  fmt(e: { kg: number | null; reps: number | null }) { return this.store.fmtSet(e); }

  private ensureDraft(s: Slide, force = false) {
    const id = s.item!.id;
    if (this.draft()[id] && !force) return;
    const n = this.setNo(s);
    const sg = this.store.suggest(id, n);
    const range = repRange(s.item!.sets);
    this.draft.update(d => ({ ...d, [id]: { kg: hasVal(sg.kg) ? String(sg.kg) : '', reps: hasVal(sg.reps) ? sg.reps : range ? range[0] : null } }));
  }
  pickSet(s: Slide, n: number) {
    this.sel.update(m => ({ ...m, [s.item!.id]: n }));
    this.ensureDraft(s, true);
  }
  d_(s: Slide) { return this.draft()[s.item!.id] || { kg: '', reps: null }; }
  setKg(s: Slide, v: string) { const id = s.item!.id; this.draft.update(d => ({ ...d, [id]: { ...this.d_(s), kg: v } })); }
  stepKg(s: Slide, dir: 1 | -1) {
    const v = parseNum(this.d_(s).kg) ?? 0;
    this.setKg(s, fmtNum(Math.max(0, v + dir * this.kgStep())));
  }
  setReps(s: Slide, r: number) { const id = s.item!.id; this.draft.update(d => ({ ...d, [id]: { ...this.d_(s), reps: r } })); }
  setStep(v: number) { this.kgStep.set(v); localStorage.setItem(STEP_KEY, String(v)); }
  repChoices(s: Slide) {
    const r = repRange(s.item!.sets);
    if (!r) return [];
    const lo = Math.max(1, r[0] - 2), hi = r[1] + 2;
    return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
  }
  target(s: Slide) { const r = repRange(s.item!.sets); return r ? (r[0] === r[1] ? String(r[0]) : r[0] + '–' + r[1]) : ''; }
  /** Resultado de la sesión anterior para esta serie, p. ej. «12 kg × 9». */
  last(s: Slide) {
    const l = this.store.lastSession(s.item!.id);
    const e = l && (l.sets[this.setNo(s) - 1] || l.sets[l.sets.length - 1]);
    if (!e) return '';
    return hasVal(e.kg) && hasVal(e.reps) ? `${fmtNum(e.kg!)} kg × ${e.reps}` : this.store.fmtSet(e);
  }
  inRange(s: Slide, n: number) { const r = repRange(s.item!.sets); return !!r && n >= r[0] && n <= r[1]; }

  save(s: Slide) {
    const id = s.item!.id, n = this.setNo(s), d = this.d_(s);
    const existed = !!this.store.entry(id, n);
    if (s.item!.simple) {
      existed ? this.store.removeSet(id, n) : this.store.saveSet(id, n, { kg: null, reps: null }, false);
      return;
    }
    this.store.saveSet(id, n, { kg: parseNum(d.kg), reps: d.reps }, !existed);
    // Prepara la siguiente serie
    this.sel.update(m => { const c = { ...m }; delete c[id]; return c; });
    this.ensureDraft(s, true);
    if (existed) return;
    // Biserie: de A pasa a B sin pausa; tras B vuelve a A si quedan series.
    if (s.partner) {
      const p = this.slides().find(x => x.item?.id === s.partner)!;
      if (this.store.nextSet(p.item!.id, p.total!) > 0) { setTimeout(() => this.goTo(p.item!.id), 350); return; }
    }
    if (this.isDone(s)) setTimeout(() => this.go(this.nextPending()), 350);
  }
  remove(s: Slide) { this.store.removeSet(s.item!.id, this.setNo(s)); this.ensureDraft(s, true); }
  private nextPending() {
    const all = this.slides();
    for (let i = this.index() + 1; i < all.length; i++) {
      const s = all[i];
      if (s.kind === 'end' || (s.kind === 'item' && s.total! > 0 && !this.isDone(s))) return i;
    }
    return all.length - 1;
  }

  /* ---------- Técnica ---------- */
  img(ex: Exercise, n: 0 | 1) { return imgUrl(ex, n); }
  openTech(ex: Exercise) { openExercise(this.dialog, ex); }
  private swapsSvc = inject(SwapsService);
  canSwap(it: Item) { return !it.simple && !it.noTrack && !!exerciseForRoutine(slotOf(it.id)); }
  swap(it: Item) { openSwap(this.dialog, it); }
  readonly progress = computed(() => this.store.dayProgress(this.day()));
  readonly pendingList = computed(() => this.itemSlides().filter(s => !this.isDone(s)));
}

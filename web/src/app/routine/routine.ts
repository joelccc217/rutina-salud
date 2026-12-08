import { Component, computed, inject, signal, OnInit, OnDestroy, TemplateRef, viewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatListModule } from '@angular/material/list';
import { MatDividerModule } from '@angular/material/divider';
import { MatChipsModule } from '@angular/material/chips';
import { MatBottomSheet } from '@angular/material/bottom-sheet';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { SheetCtl, DialogCtl } from '../core/sheet';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Router } from '@angular/router';
import { NgTemplateOutlet } from '@angular/common';
import { ApiService } from '../core/api.service';
import { TimerService } from '../core/timer.service';
import { ToastService } from '../core/toast.service';
import { RoutineStore, LogEntry, SETS_URL as URL } from './routine.store';
import { routineData, itemsOfDay, baseItemsOfDay, totalSets, findItem, Item, Day } from './routine.data';
import { exerciseForRoutine } from '../exercises/exercise.data';
import { SwapsService, resolveItem, suggestionsFor, slotOf } from './swaps';
import { openSwap } from './swap-dialog';
import { openExercise } from '../exercises/open-exercise';
import { localDate, weekKey, todayIndex, shortDate, fmtNum, hasVal, parseNum, pad, exportFile } from '../core/util';

export type { LogEntry } from './routine.store';
interface SheetState { id: string; n: number; total: number; item: Item; existing: boolean; kg: string; reps: string; placeholder: string }


@Component({
  selector: 'app-routine',
  imports: [FormsModule, NgTemplateOutlet, RouterLink, MatButtonModule, MatButtonToggleModule, MatCardModule, MatIconModule, MatProgressBarModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatToolbarModule, MatListModule, MatDividerModule, MatChipsModule, MatDialogModule],
  templateUrl: './routine.html',
})
export class Routine implements OnInit, OnDestroy {
  private api = inject(ApiService);
  private toast = inject(ToastService);
  readonly timer = inject(TimerService);
  private setSheet = new SheetCtl(inject(MatBottomSheet));
  private dialog = inject(MatDialog);
  private histDlg = new DialogCtl(this.dialog);
  private setTpl = viewChild.required<TemplateRef<unknown>>('setTpl');
  private histTpl = viewChild.required<TemplateRef<unknown>>('histTpl');

  readonly days = routineData;
  readonly exFor = exerciseForRoutine;
  openTech(id: string) { const ex = exerciseForRoutine(id); if (ex) openExercise(this.dialog, ex); }
  private swapsSvc = inject(SwapsService);
  readonly res = (b: Item | Partial<Item>) => resolveItem(b as Item);
  canSwap(item: Item) { return !item.simple && !item.noTrack && !!exerciseForRoutine(slotOf(item.id)); }
  swap(item: Item) { openSwap(this.dialog, item); }
  /** Hasta dos equivalentes directos de la biblioteca, como recomendación en la tarjeta. */
  equivalents(item: Item) {
    if (!this.canSwap(item)) return '';
    return suggestionsFor(item.id).filter(s => s.kind === 'equivalente').slice(0, 2).map(s => s.ex.name).join(' · ');
  }
  readonly store = inject(RoutineStore);
  readonly log = this.store.log;
  readonly currentDay = signal(this.initialDay());
  readonly sheet = signal<SheetState | null>(null);
  readonly histOpen = signal(false);
  readonly histFilter = signal('');

  readonly week = this.store.week;
  readonly setData = this.store.setData;
  readonly day = computed(() => this.days[this.currentDay()]);

  shortDate = shortDate; totalSets = totalSets; itemsOfDay = itemsOfDay;

  private initialDay() {
    const v = parseInt(localStorage.getItem('fit_current_day') ?? '', 10);
    return v >= 0 && v <= 6 ? v : todayIndex();
  }

  ngOnDestroy() { document.body.classList.remove('with-timer'); }
  openHist() { this.histOpen.set(true); this.histDlg.open(this.histTpl(), () => this.histOpen.set(false)); }
  closeHist() { this.histDlg.close(); }

  async ngOnInit() {
    document.body.classList.add('with-timer');
    this.swapsSvc.load();
    await this.store.load();
  }

  private commit(next: LogEntry[]) { this.store.commit(next); }

  /* ---------- Cálculos ---------- */
  doneCount(id: string) { return this.store.doneCount(id); }
  dayProgress(d: Day) { return this.store.dayProgress(d); }
  isComplete(d: Day) { return this.store.isComplete(d); }
  fmtSet(e: { kg: number | null; reps: number | null }) { return this.store.fmtSet(e); }
  volOf(e: LogEntry) { return hasVal(e.kg) && hasVal(e.reps) ? e.kg! * e.reps! : 0; }
  lastSession(id: string) { return this.store.lastSession(id); }
  chips(item: Item) {
    const total = totalSets(item), arr = this.setData()[item.id] || [];
    const out: { n: number; label: string; cls: string }[] = [];
    let nextDone = false;
    for (let n = 1; n <= total; n++) {
      const e = arr[n - 1];
      const isNext = !e && !nextDone;
      if (isNext) nextDone = true;
      out.push({ n, label: e ? (item.simple ? 'Hecho' : this.fmtSet(e)) : total === 1 ? 'Hecho' : String(n), cls: e ? 'on' : isNext ? 'next' : '' });
    }
    return out;
  }
  lastLine(item: Item) {
    if (item.simple) return '';
    const l = this.lastSession(item.id);
    return l ? `Anterior · ${shortDate(l.date)}: ${l.sets.map(s => this.fmtSet(s)).join(' · ')}` : '';
  }

  /* ---------- Acciones ---------- */
  private router = inject(Router);
  train() { this.router.navigate(['/entrenar', this.currentDay()]); }
  selectDay(i: number) { this.currentDay.set(i); localStorage.setItem('fit_current_day', String(i)); window.scrollTo({ top: 0 }); }

  resetDay() {
    if (!confirm('¿Reiniciar el progreso de este día? Las series se quitarán también del historial.')) return;
    const ids = new Set(itemsOfDay(this.day()).map(i => i.id));
    const keys = this.log().filter(e => ids.has(e.exId) && e.k.startsWith(this.week + '|')).map(e => e.k);
    this.commit(this.log().filter(e => !keys.includes(e.k)));
    if (keys.length) this.api.queue('POST', '/api/sets/delete', { keys });
  }

  openSet(id: string, n: number) {
    const f = findItem(id); if (!f) return;
    const item = f.item, total = totalSets(item);
    const existing = (this.setData()[id] || [])[n - 1];
    if (item.simple) { existing ? this.removeSet(id, n) : this.saveSet(id, n, { kg: null, reps: null }, false); return; }
    const sg = this.store.suggest(id, n);
    const kg = hasVal(sg.kg) ? sg.kg : '', reps = hasVal(sg.reps) ? sg.reps : '';
    this.sheet.set({ id, n, total, item, existing: !!existing, kg: String(kg), reps: String(reps), placeholder: (String(item.sets).split('×')[1] || '').trim() });
    this.setSheet.open(this.setTpl(), () => this.sheet.set(null));
  }
  closeSheet() { this.setSheet.close(); }
  step(field: 'kg' | 'reps', delta: number) {
    const s = this.sheet(); if (!s) return;
    let v = parseNum(s[field]);
    if (v === null) v = field === 'reps' ? parseInt(s.placeholder, 10) || 0 : 0;
    s[field] = String(Math.max(0, +(v + delta).toFixed(2)));
    this.sheet.set({ ...s });
  }
  sheetSave() {
    const s = this.sheet(); if (!s) return;
    const r = parseNum(s.reps);
    this.saveSet(s.id, s.n, { kg: parseNum(s.kg), reps: r === null ? null : Math.round(r) }, !s.existing);
    this.closeSheet();
  }
  sheetRemove() { const s = this.sheet(); if (!s) return; this.removeSet(s.id, s.n); this.closeSheet(); }

  saveSet(id: string, n: number, data: { kg: number | null; reps: number | null }, startRest: boolean) { this.store.saveSet(id, n, data, startRest); }
  removeSet(id: string, n: number) { this.store.removeSet(id, n); }

  /* ---------- Historial ---------- */
  /** Ejercicios vigentes de cada día más los que se cambiaron y tienen series registradas. */
  readonly histOptions = computed(() => {
    const logged = [...new Set(this.log().map(e => e.exId))];
    return routineData.map(d => {
      const items = itemsOfDay(d).filter(i => totalSets(i) > 0 && !i.simple);
      const ids = new Set(items.map(i => i.id)), slots = new Set(baseItemsOfDay(d).map(i => i.id));
      for (const id of logged) {
        if (ids.has(id) || !slots.has(slotOf(id))) continue;
        const f = findItem(id); if (f && totalSets(f.item) > 0 && !f.item.simple) items.push(f.item);
      }
      return { label: `${d.day} · ${d.title}`, items };
    });
  });
  readonly histRows = computed(() => { const f = this.histFilter(); return this.log().filter(e => !f || e.exId === f); });
  readonly histBest = computed(() => {
    const rows = this.histRows().filter(e => hasVal(e.kg));
    if (!this.histFilter() || !rows.length) return null;
    return rows.reduce((m, e) => (e.kg! > m.kg! || (e.kg === m.kg && (e.reps || 0) > (m.reps || 0)) ? e : m));
  });
  readonly histDays = computed(() => {
    const rows = this.histRows();
    return [...new Set(rows.map(e => e.date))].sort().reverse().map(date => {
      const dr = rows.filter(e => e.date === date);
      const vol = dr.reduce((s, e) => s + this.volOf(e), 0);
      const exs = [...new Set(dr.map(e => e.exId))].map(id => {
        const er = dr.filter(e => e.exId === id).sort((a, b) => a.set - b.set);
        return { name: er[0].ex, sets: er.map(s => this.fmtSet(s)).join(' · ') };
      });
      return { date, day: dr[0].day, vol: vol ? Math.round(vol).toLocaleString('es-PE') + ' kg' : '', exs };
    });
  });

  buildCSV() {
    const esc = (v: unknown) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const head = ['fecha', 'hora', 'dia', 'ejercicio', 'serie', 'peso_kg', 'reps', 'volumen_kg'];
    const sorted = [...this.log()].sort((a, b) => (a.t < b.t ? -1 : 1));
    return [head.join(','), ...sorted.map(e => [e.date, e.time, e.day, e.ex, e.set, e.kg, e.reps, this.volOf(e) || ''].map(esc).join(','))].join('\n');
  }
  async exportCSV() {
    if (!this.log().length) return this.toast.say('No hay datos para exportar');
    if (!(await exportFile(`entrenamiento_${localDate()}.csv`, this.buildCSV(), 'text/csv', true))) this.toast.say('Si no se descargó, usa «Copiar CSV»');
  }
  async copyCSV() {
    if (!this.log().length) return this.toast.say('No hay datos para copiar');
    try { await navigator.clipboard.writeText(this.buildCSV()); this.toast.say('CSV copiado: pégalo en Excel o Sheets'); }
    catch { this.toast.say('No se pudo copiar'); }
  }
  exportJSON() {
    const weights: Record<string, number> = {};
    this.log().forEach(e => { if (hasVal(e.kg)) weights[e.exId] = e.kg!; });
    exportFile(`respaldo_rutina_${localDate()}.json`, JSON.stringify({ version: 1, log: this.log(), weights }, null, 1), 'application/json', false);
  }
  importJSON(ev: Event) {
    const input = ev.target as HTMLInputElement, file = input.files?.[0];
    if (!file) return;
    const r = new FileReader();
    r.onload = async () => {
      try {
        const data = JSON.parse(String(r.result));
        const res = await this.api.post<{ added: number }>('/api/sets/import', { log: data.log || [] });
        const fresh = await this.api.get<LogEntry[]>(URL);
        this.commit(fresh);
        this.toast.say(`Importadas ${res.added} series`);
      } catch { this.toast.say('No se pudo importar (archivo no válido o sin conexión)'); }
      input.value = '';
    };
    r.readAsText(file);
  }
  clearLog() {
    if (!confirm('¿Borrar TODO el historial y el progreso de la semana? No se puede deshacer. Considera exportar antes.')) return;
    this.commit([]);
    this.api.queue('POST', '/api/sets/clear');
    this.toast.say('Historial borrado');
  }
}

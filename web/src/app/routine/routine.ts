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
import { NgTemplateOutlet } from '@angular/common';
import { ApiService } from '../core/api.service';
import { TimerService } from '../core/timer.service';
import { ToastService } from '../core/toast.service';
import { routineData, itemsOfDay, totalSets, findItem, Item, Day } from './routine.data';
import { exerciseForRoutine } from '../exercises/exercise.data';
import { openExercise } from '../exercises/open-exercise';
import { localDate, weekKey, todayIndex, shortDate, fmtNum, hasVal, parseNum, pad, exportFile } from '../core/util';

export interface LogEntry {
  k: string; t: string; date: string; time: string; day: string; exId: string; ex: string; set: number;
  kg: number | null; reps: number | null;
}
interface SheetState { id: string; n: number; total: number; item: Item; existing: boolean; kg: string; reps: string; placeholder: string }

const URL = '/api/sets';

@Component({
  selector: 'app-routine',
  imports: [FormsModule, NgTemplateOutlet, MatButtonModule, MatButtonToggleModule, MatCardModule, MatIconModule, MatProgressBarModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatToolbarModule, MatListModule, MatDividerModule, MatChipsModule, MatDialogModule],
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
  readonly log = signal<LogEntry[]>(this.api.cached<LogEntry[]>(URL) || []);
  readonly currentDay = signal(this.initialDay());
  readonly sheet = signal<SheetState | null>(null);
  readonly histOpen = signal(false);
  readonly histFilter = signal('');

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
    await this.api.flush();
    if (this.api.pending() > 0) return; // hay cambios locales sin subir: no pisarlos
    const data = await this.api.getCached<LogEntry[]>(URL).catch(() => null);
    if (data) this.log.set(data);
  }

  private commit(next: LogEntry[]) { this.log.set(next); this.api.setCache(URL, next); }

  /* ---------- Cálculos ---------- */
  doneCount(id: string) { return (this.setData()[id] || []).filter(Boolean).length; }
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
  volOf(e: LogEntry) { return hasVal(e.kg) && hasVal(e.reps) ? e.kg! * e.reps! : 0; }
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
    let kg: any = '', reps: any = '';
    if (existing) { kg = hasVal(existing.kg) ? existing.kg : ''; reps = hasVal(existing.reps) ? existing.reps : ''; }
    else {
      const prev = (this.setData()[id] || []).slice(0, n - 1).filter(Boolean).pop();
      const last = this.lastSession(id);
      const lastSet = last && (last.sets[n - 1] || last.sets[last.sets.length - 1]);
      const src = prev || lastSet;
      const lw = this.lastWeight(id);
      kg = src && hasVal(src.kg) ? src.kg : hasVal(lw) ? lw : '';
      reps = src && hasVal(src.reps) ? src.reps : '';
    }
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

  saveSet(id: string, n: number, data: { kg: number | null; reps: number | null }, startRest: boolean) {
    const f = findItem(id)!; const item = f.item;
    const now = new Date();
    const k = `${this.week}|${id}|${n}`;
    const entry: LogEntry = {
      k, t: now.toISOString(), date: localDate(now), time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
      day: `${f.day.day} ${f.day.title}`, exId: id, ex: item.name, set: n, kg: data.kg, reps: data.reps,
    };
    this.commit([...this.log().filter(e => e.k !== k), entry]);
    this.api.queue('PUT', URL, entry);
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

  /* ---------- Historial ---------- */
  readonly histOptions = routineData.map(d => ({
    label: `${d.day} · ${d.title}`,
    items: itemsOfDay(d).filter(i => totalSets(i) > 0 && !i.simple),
  }));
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

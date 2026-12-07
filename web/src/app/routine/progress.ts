import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { RoutineStore, Session } from './routine.store';
import { routineData, itemsOfDay, Item } from './routine.data';
import { fmtNum, shortDate, todayIndex } from '../core/util';

interface Row { item: Item; sessions: Session[]; rec: ReturnType<RoutineStore['records']>; adv: ReturnType<RoutineStore['advice']>; spark: string | null; delta: number | null }

/** Progreso por ejercicio: récords, última sesión, tendencia del 1RM estimado y sugerencia de carga. */
@Component({
  selector: 'app-progress',
  imports: [RouterLink, MatButtonModule, MatButtonToggleModule, MatCardModule, MatIconModule],
  styles: `
    svg.spark { width: 100%; height: 48px; display: block; margin-top: 8px; }
    .recs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 8px; }
    .recs div { text-align: center; }
    .adv { display: flex; gap: 8px; align-items: center; padding: 8px 12px; border-radius: 12px; margin-top: 8px; background: var(--mat-sys-surface-container-high); }
    .adv.up { background: var(--mat-sys-tertiary-container); color: var(--mat-sys-on-tertiary-container); }
  `,
  template: `
    <div class="page">
      <div class="row"><a matButton routerLink="/rutina"><mat-icon>arrow_back</mat-icon>Rutina</a></div>
      <mat-button-toggle-group class="full" hideSingleSelectionIndicator [value]="dayIdx()" (change)="dayIdx.set($event.value)" aria-label="Día">
        @for (d of days; track d.day; let i = $index) { <mat-button-toggle class="grow" [value]="i">{{ d.day }}</mat-button-toggle> }
      </mat-button-toggle-group>
      <h1 class="title-l">{{ days[dayIdx()].title }}</h1>
      @for (r of rows(); track r.item.id) {
        <mat-card appearance="outlined">
          <mat-card-header>
            <mat-card-title>{{ r.item.num }}. {{ r.item.name }}</mat-card-title>
            <mat-card-subtitle>{{ r.item.sets }}{{ r.sessions.length ? ' · ' + r.sessions.length + ' sesiones' : '' }}</mat-card-subtitle>
          </mat-card-header>
          <mat-card-content>
            @if (!r.sessions.length) {
              <p class="muted">Aún sin registros.</p>
            } @else {
              <div class="recs">
                <div><div class="title-m num">{{ r.rec.maxKg ? fmt(r.rec.maxKg) + ' kg' : '—' }}</div><div class="muted">más peso</div></div>
                <div><div class="title-m num">{{ r.rec.best1rm ? fmt(r.rec.best1rm, 1) + ' kg' : r.rec.maxReps + ' reps' }}</div><div class="muted">{{ r.rec.best1rm ? '1RM estimado' : 'más reps' }}</div></div>
                <div><div class="title-m num">{{ r.rec.maxVolume ? fmt(r.rec.maxVolume, 0) : '—' }}</div><div class="muted">volumen (kg×reps)</div></div>
              </div>
              @let last = r.sessions[r.sessions.length - 1];
              <p class="muted" style="margin:8px 0 0">Última: {{ short(last.date) }} · {{ setsText(last) }}@if (r.delta !== null) { · {{ r.delta >= 0 ? '+' : '' }}{{ fmt(r.delta, 1) }}% 1RM vs. 4 sesiones antes }</p>
              @if (r.spark) {
                <svg class="spark" viewBox="0 0 300 48" preserveAspectRatio="none" aria-label="Tendencia del 1RM estimado">
                  <polyline [attr.points]="r.spark" fill="none" stroke="var(--mat-sys-primary)" stroke-width="2" vector-effect="non-scaling-stroke" />
                </svg>
              }
              @if (r.adv; as a) {
                <div class="adv" [class.up]="a.up"><mat-icon>{{ a.up ? 'trending_up' : 'trending_flat' }}</mat-icon><span>{{ a.text }}</span></div>
              }
            }
          </mat-card-content>
        </mat-card>
      }
      <p class="muted">1RM estimado con la fórmula de Epley: sirve para ver si progresas, no para probar tu máximo. Con L5-S1, prioriza técnica y sube de a poco.</p>
    </div>
  `,
})
export class Progress implements OnInit {
  private store = inject(RoutineStore);
  readonly days = routineData;
  readonly dayIdx = signal(todayIndex());
  readonly rows = computed<Row[]>(() => {
    this.store.log();
    return itemsOfDay(this.days[this.dayIdx()]).filter(i => !i.noTrack).map(item => {
      const sessions = this.store.sessions(item.id);
      const pts = sessions.map(s => s.best1rm || s.sets.reduce((m, x) => Math.max(m, x.reps || 0), 0)).slice(-20);
      let spark: string | null = null;
      if (pts.length >= 2) {
        const mn = Math.min(...pts), mx = Math.max(...pts), k = mx - mn || 1;
        spark = pts.map((v, i) => `${((i / (pts.length - 1)) * 296 + 2).toFixed(1)},${(44 - ((v - mn) / k) * 40).toFixed(1)}`).join(' ');
      }
      const a = sessions.at(-1)?.best1rm, b = sessions.at(-5)?.best1rm;
      return { item, sessions, rec: this.store.records(item.id), adv: this.store.advice(item.id), spark, delta: a && b ? (a / b - 1) * 100 : null };
    });
  });
  ngOnInit() { this.store.load(); }
  fmt(n: number, d = 2) { return d === 2 ? fmtNum(n) : n.toFixed(d); }
  short(d: string) { return shortDate(d); }
  setsText(s: Session) { return s.sets.map(x => this.store.fmtSet(x)).join(' · '); }
}

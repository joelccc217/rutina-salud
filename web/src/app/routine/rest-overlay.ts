import { Component, computed, inject, signal } from '@angular/core';
import { SwPush } from '@angular/service-worker';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { TimerService } from '../core/timer.service';
import { ApiService } from '../core/api.service';
import { ToastService } from '../core/toast.service';
import { RoutineStore, repRangeOf } from './routine.store';
import { findItem, routineData } from './routine.data';
import { fmtNum, hasVal, parseNum } from '../core/util';

const RPES = [6, 7, 8, 9, 10];

/** Pantalla completa de descanso: reloj grande, avance del día, la serie recién hecha (corregir + RPE) y la siguiente. */
@Component({
  selector: 'app-rest-overlay',
  imports: [MatButtonModule, MatButtonToggleModule, MatCardModule, MatIconModule, MatProgressBarModule],
  template: `
    @if (timer.open()) {
      <div class="rest-overlay" role="dialog" aria-label="Descanso">
        <div class="rest-top">
          <span class="title-m muted">{{ timer.finished() ? 'Descanso terminado' : 'Descanso' }}</span>
          <span class="spacer"></span>
          <button matButton="outlined" (click)="timer.minimize()"><mat-icon>expand_more</mat-icon>Minimizar</button>
        </div>

        @if (ctx(); as c) {
          @let p = progress();
          <div class="rest-session">
            <div class="row"><span class="title-s">Ejercicio {{ c.exNo }} de {{ c.exCount }}</span><span class="spacer"></span><span class="muted num">{{ p.done }}/{{ p.total }} series</span></div>
            <mat-progress-bar mode="determinate" [value]="p.total ? (p.done / p.total) * 100 : 0" />
          </div>
        }

        <div class="rest-clock">
          <div class="time" aria-live="polite" [style.font-size.px]="timeSize" [class.warn]="timer.phase() === 'warn'" [class.good]="timer.finished()">{{ timer.text() }}</div>
          <mat-progress-bar class="rest-bar" mode="determinate" [value]="timer.finished() ? 100 : timer.fraction() * 100" [color]="timer.phase() === 'warn' ? 'warn' : 'primary'" />
          <div class="muted">{{ timer.finished() ? 'a la siguiente serie' : 'restantes' }}</div>
        </div>

        <div class="title-l">{{ timer.label() || 'Descanso libre' }}</div>

        @if (ctx(); as c) {
          @if (done(); as e) {
            <mat-card appearance="outlined" class="rest-card">
              <div class="rest-card-head"><mat-icon>check_circle</mat-icon><span>Serie {{ c.n }} de {{ c.total }} registrada</span></div>
              @if (!simple(c.id)) {
                <div class="rest-adj">
                  <div class="rest-num">
                    <button matIconButton (click)="doneKg(-1)" aria-label="Restar peso"><mat-icon>remove</mat-icon></button>
                    <span class="num">{{ kgText(e.kg) }}</span>
                    <button matIconButton (click)="doneKg(1)" aria-label="Sumar peso"><mat-icon>add</mat-icon></button>
                  </div>
                  <div class="rest-num">
                    <button matIconButton (click)="doneReps(-1)" aria-label="Restar repetición"><mat-icon>remove</mat-icon></button>
                    <span class="num">{{ e.reps ?? '—' }} reps</span>
                    <button matIconButton (click)="doneReps(1)" aria-label="Sumar repetición"><mat-icon>add</mat-icon></button>
                  </div>
                </div>
              }
              <div class="rest-rpe">
                <span class="muted">Esfuerzo (RPE)</span>
                <mat-button-toggle-group hideSingleSelectionIndicator [value]="e.rpe ?? null" (change)="setRpe($event.value)" aria-label="Esfuerzo percibido de 6 a 10">
                  @for (r of rpes; track r) { <mat-button-toggle [value]="r">{{ r }}</mat-button-toggle> }
                </mat-button-toggle-group>
              </div>
              @if (e.rpe != null) { <div class="muted rest-hint">{{ rpeHint(e.rpe) }}</div> }
            </mat-card>
          }

          @if (c.next; as nx) {
            @let dr = nextDraft();
            <mat-card appearance="outlined" class="rest-card">
              <div class="rest-card-head"><mat-icon>arrow_forward</mat-icon>
                <span>{{ nx.id === c.id ? 'Siguiente: serie ' + nx.n + ' de ' + nx.total : 'Siguiente: ' + name(nx.id) + ' · serie ' + nx.n }}</span>
              </div>
              <div class="muted">Objetivo: {{ target(nx.id) }}@if (lastTime(nx.id, nx.n); as l) { · Última vez: {{ l }} }</div>
              @if (!simple(nx.id)) {
                <div class="rest-adj">
                  <div class="rest-num">
                    <button matIconButton (click)="nextKg(-1)" aria-label="Restar peso a la siguiente serie"><mat-icon>remove</mat-icon></button>
                    <span class="num">{{ dr.kg === '' ? '— kg' : dr.kg + ' kg' }}</span>
                    <button matIconButton (click)="nextKg(1)" aria-label="Sumar peso a la siguiente serie"><mat-icon>add</mat-icon></button>
                  </div>
                  <div class="rest-num">
                    <button matIconButton (click)="nextReps(-1)" aria-label="Restar repetición a la siguiente serie"><mat-icon>remove</mat-icon></button>
                    <span class="num">{{ dr.reps ?? '—' }} reps</span>
                    <button matIconButton (click)="nextReps(1)" aria-label="Sumar repetición a la siguiente serie"><mat-icon>add</mat-icon></button>
                  </div>
                </div>
              }
            </mat-card>
          } @else {
            <div class="muted">¡Última serie del día! Toca terminar al volver.</div>
          }
        } @else {
          <div class="muted">{{ timer.sub() || 'Respira · core activo' }}</div>
        }

        @if (askPush()) {
          <button matButton (click)="enablePush()"><mat-icon>notifications_active</mat-icon>Avisarme aunque la pantalla esté apagada</button>
        }

        <div class="rest-actions">
          <button matButton="outlined" (click)="timer.adjust(-15)">−15 s</button>
          <button matButton="outlined" (click)="timer.adjust(15)">+15 s</button>
        </div>
        <div class="rest-actions">
          <button matButton="filled" style="height:56px" (click)="timer.stop()">{{ timer.finished() ? 'Continuar' : 'Saltar descanso' }}</button>
        </div>
      </div>
    }
  `,
})
export class RestOverlay {
  readonly timer = inject(TimerService);
  readonly store = inject(RoutineStore);
  private api = inject(ApiService);
  private toast = inject(ToastService);
  private sw = inject(SwPush);
  readonly rpes = RPES;

  /** Los números del reloj ocupan casi todo el ancho del celular. */
  readonly timeSize = Math.round(Math.max(72, Math.min((Math.min(window.innerWidth, 460) - 32) * 0.32, window.innerHeight * 0.17)));

  readonly ctx = computed(() => { const c = this.store.rest(); return c && c.run === this.timer.run() ? c : null; });
  readonly progress = computed(() => { const c = this.ctx(); return c ? this.store.dayProgress(routineData[c.dayIdx]) : { done: 0, total: 0 }; });
  readonly done = computed(() => { const c = this.ctx(); return c ? this.store.entry(c.id, c.n) : null; });
  readonly nextDraft = computed(() => { const n = this.ctx()?.next; return (n && this.store.draft()[n.id]) || { kg: '', reps: null }; });

  private readonly subscribed = signal(true);
  readonly askPush = computed(() => this.sw.isEnabled && !this.subscribed() && !this.timer.finished());

  constructor() {
    if (this.sw.isEnabled) this.sw.subscription.subscribe(s => this.subscribed.set(!!s));
  }

  private step() { return parseFloat(localStorage.getItem('fit_kg_step') || '') || 2.5; }
  simple(id: string) { return !!findItem(id)?.item.simple; }
  name(id: string) { const it = findItem(id)?.item; return it ? `${it.num}. ${it.name}` : ''; }
  target(id: string) { const r = repRangeOf(findItem(id)?.item.sets || ''); return r ? (r[0] === r[1] ? r[0] : `${r[0]}–${r[1]}`) + ' reps' : findItem(id)?.item.sets || ''; }
  lastTime(id: string, n: number) {
    const l = this.store.lastSession(id), e = l && (l.sets[n - 1] || l.sets[l.sets.length - 1]);
    if (!e) return '';
    return hasVal(e.kg) && hasVal(e.reps) ? `${fmtNum(e.kg!)} kg × ${e.reps}` : this.store.fmtSet(e);
  }
  kgText(kg: number | null) { return hasVal(kg) ? fmtNum(kg!) + ' kg' : '— kg'; }
  rpeHint(r: number | null | undefined) {
    return r == null ? 'Qué tan dura fue: 10 = no podías ni una más' : r >= 10 ? 'Al fallo: cuida la lumbar, baja un poco' : r >= 9 ? 'Te quedaba 1 repetición' : r >= 8 ? 'Te quedaban 2 repeticiones' : r >= 7 ? 'Te quedaban 3 repeticiones' : 'Fácil: puedes subir peso';
  }

  doneKg(dir: 1 | -1) { const c = this.ctx(), e = this.done(); if (c && e) this.store.updateSet(c.id, c.n, { kg: Math.max(0, +((e.kg || 0) + dir * this.step()).toFixed(2)) }); }
  doneReps(dir: 1 | -1) { const c = this.ctx(), e = this.done(); if (c && e) this.store.updateSet(c.id, c.n, { reps: Math.max(0, (e.reps || 0) + dir) }); }
  setRpe(r: number) { const c = this.ctx(); if (c) this.store.updateSet(c.id, c.n, { rpe: r }); }
  nextKg(dir: 1 | -1) {
    const n = this.ctx()?.next; if (!n) return;
    const v = parseNum(this.nextDraft().kg) ?? 0;
    this.store.setDraft(n.id, { kg: fmtNum(Math.max(0, v + dir * this.step())) });
  }
  nextReps(dir: 1 | -1) { const n = this.ctx()?.next; if (n) this.store.setDraft(n.id, { reps: Math.max(1, (this.nextDraft().reps || 0) + dir) }); }

  async enablePush() {
    try {
      const { publicKey } = await this.api.get<{ publicKey: string }>('/api/push/key');
      const sub = await this.sw.requestSubscription({ serverPublicKey: publicKey });
      await this.api.post('/api/push/subscribe', sub.toJSON());
      this.toast.say('Listo: te avisaré al terminar el descanso');
    } catch {
      this.toast.say(typeof Notification !== 'undefined' && Notification.permission === 'denied' ? 'Permiso denegado: actívalo en los ajustes del sitio' : 'No se pudo activar');
    }
  }
}

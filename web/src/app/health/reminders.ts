import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SwPush } from '@angular/service-worker';
import { firstValueFrom } from 'rxjs';
import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { ApiService } from '../core/api.service';
import { ToastService } from '../core/toast.service';

interface Reminders {
  workout: { on: boolean; time: string; days: number[] };
  water: { on: boolean; from: string; to: string; every: number };
  weigh: { on: boolean; time: string };
  protein: { on: boolean; time: string };
  weekly: { on: boolean; time: string };
}
const DAYS = [{ v: 1, l: 'Lu' }, { v: 2, l: 'Ma' }, { v: 3, l: 'Mi' }, { v: 4, l: 'Ju' }, { v: 5, l: 'Vi' }, { v: 6, l: 'Sá' }, { v: 0, l: 'Do' }];

/** Recordatorios por notificación push: entrenar, agua, peso, proteína y resumen del domingo. */
@Component({
  selector: 'app-reminders',
  imports: [FormsModule, MatCardModule, MatButtonModule, MatIconModule, MatSlideToggleModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  styles: `.r { display: flex; align-items: center; gap: 12px; margin-top: 12px; flex-wrap: wrap; } .r mat-slide-toggle { flex: 1 1 180px; } .r mat-form-field { width: 120px; }`,
  template: `
    <mat-card appearance="outlined">
      <mat-card-header>
        <mat-icon mat-card-avatar>notifications</mat-icon>
        <mat-card-title>Recordatorios</mat-card-title>
        <mat-card-subtitle>{{ status() }}</mat-card-subtitle>
      </mat-card-header>
      <mat-card-content>
        @if (cfg(); as c) {
          <div class="r">
            <mat-slide-toggle [checked]="c.workout.on" (change)="c.workout.on = $event.checked; save()">Entrenar</mat-slide-toggle>
            <mat-form-field><mat-label>Hora</mat-label><input matInput type="time" [(ngModel)]="c.workout.time" (change)="save()"></mat-form-field>
          </div>
          @if (c.workout.on) {
            <mat-form-field class="full" style="margin-top:8px"><mat-label>Días</mat-label>
              <mat-select multiple [(ngModel)]="c.workout.days" (selectionChange)="save()">@for (d of days; track d.v) { <mat-option [value]="d.v">{{ d.l }}</mat-option> }</mat-select>
            </mat-form-field>
          }
          <div class="r">
            <mat-slide-toggle [checked]="c.water.on" (change)="c.water.on = $event.checked; save()">Agua cada</mat-slide-toggle>
            <mat-form-field><mat-label>Horas</mat-label><mat-select [(ngModel)]="c.water.every" (selectionChange)="save()">@for (h of [1, 2, 3]; track h) { <mat-option [value]="h">{{ h }} h</mat-option> }</mat-select></mat-form-field>
          </div>
          @if (c.water.on) {
            <div class="grid2" style="margin-top:8px">
              <mat-form-field><mat-label>Desde</mat-label><input matInput type="time" [(ngModel)]="c.water.from" (change)="save()"></mat-form-field>
              <mat-form-field><mat-label>Hasta</mat-label><input matInput type="time" [(ngModel)]="c.water.to" (change)="save()"></mat-form-field>
            </div>
          }
          <div class="r">
            <mat-slide-toggle [checked]="c.protein.on" (change)="c.protein.on = $event.checked; save()">Proteína pendiente</mat-slide-toggle>
            <mat-form-field><mat-label>Hora</mat-label><input matInput type="time" [(ngModel)]="c.protein.time" (change)="save()"></mat-form-field>
          </div>
          <div class="r">
            <mat-slide-toggle [checked]="c.weigh.on" (change)="c.weigh.on = $event.checked; save()">Pesarte</mat-slide-toggle>
            <mat-form-field><mat-label>Hora</mat-label><input matInput type="time" [(ngModel)]="c.weigh.time" (change)="save()"></mat-form-field>
          </div>
          <div class="r">
            <mat-slide-toggle [checked]="c.weekly.on" (change)="c.weekly.on = $event.checked; save()">Resumen del domingo</mat-slide-toggle>
            <mat-form-field><mat-label>Hora</mat-label><input matInput type="time" [(ngModel)]="c.weekly.time" (change)="save()"></mat-form-field>
          </div>
          <p class="muted" style="margin-top:12px">Solo avisa si hace falta: no te recuerda entrenar si ya registraste series, ni el agua si llegaste a la meta.</p>
        }
      </mat-card-content>
      <mat-card-actions>
        @if (!subscribed()) {
          <button matButton="filled" (click)="enable()" [disabled]="!sw.isEnabled"><mat-icon>notifications_active</mat-icon>Activar en este celular</button>
        } @else {
          <button matButton="tonal" (click)="test()"><mat-icon>send</mat-icon>Probar</button>
          <button matButton (click)="disable()">Desactivar aquí</button>
        }
      </mat-card-actions>
    </mat-card>
  `,
})
export class RemindersCard implements OnInit {
  readonly sw = inject(SwPush);
  private api = inject(ApiService);
  private toast = inject(ToastService);
  readonly cfg = signal<Reminders | null>(null);
  readonly subscribed = signal(false);
  readonly days = DAYS;

  status() {
    if (!this.sw.isEnabled) return 'Instala la app (o ábrela desde el dominio con HTTPS) para recibir avisos';
    if (typeof Notification !== 'undefined' && Notification.permission === 'denied') return 'Notificaciones bloqueadas en el navegador';
    return this.subscribed() ? 'Activas en este celular' : 'Desactivadas en este celular';
  }
  async ngOnInit() {
    this.api.get<Reminders>('/api/reminders').then(c => this.cfg.set(c)).catch(() => {});
    if (this.sw.isEnabled) this.sw.subscription.subscribe(s => this.subscribed.set(!!s));
  }
  save() {
    const c = this.cfg(); if (!c) return;
    this.cfg.set({ ...c });
    this.api.queue('PUT', '/api/settings/reminders', { value: c });
  }
  async enable() {
    try {
      const { publicKey } = await this.api.get<{ publicKey: string }>('/api/push/key');
      const sub = await this.sw.requestSubscription({ serverPublicKey: publicKey });
      await this.api.post('/api/push/subscribe', sub.toJSON());
      this.toast.say('Notificaciones activadas');
    } catch (e: any) {
      this.toast.say(typeof Notification !== 'undefined' && Notification.permission === 'denied'
        ? 'Permiso denegado: actívalo en los ajustes del sitio' : 'No se pudo activar: ' + (e?.message || 'error'));
    }
  }
  async disable() {
    try {
      const sub = await firstValueFrom(this.sw.subscription);
      if (sub) await this.api.post('/api/push/unsubscribe', { endpoint: sub.endpoint });
      await this.sw.unsubscribe();
    } catch { /* */ }
  }
  async test() {
    try { const r = await this.api.post<{ sent: number }>('/api/push/test'); this.toast.say(r.sent ? 'Enviada' : 'No hay celulares suscritos'); }
    catch { this.toast.say('Sin conexión'); }
  }
}

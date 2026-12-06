import { Component, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { TimerService } from './core/timer.service';
import { ToastService } from './core/toast.service';
import { ApiService } from './core/api.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <router-outlet />

    @if (showNav()) {
      @if (api.pending() > 0 || !api.online()) {
        <div class="sync-pill off" style="position:fixed;top:calc(8px + env(safe-area-inset-top));left:50%;transform:translateX(-50%);z-index:110;background:var(--bg)">
          Sin conexión · {{ api.pending() }} cambio(s) por subir
        </div>
      }
      <nav class="bottom-nav">
        <a routerLink="/rutina" routerLinkActive="active"><span class="ic">🏋️</span>Rutina</a>
        <a routerLink="/salud" routerLinkActive="active"><span class="ic">🥗</span>Salud</a>
        <a routerLink="/productos" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: false }"><span class="ic">🛒</span>Productos</a>
      </nav>
    }

    <div class="rest" [class.open]="timer.open()" [class]="'ph-' + timer.phase()" role="dialog" aria-live="polite" aria-label="Descanso">
      <button class="rest-min" (click)="timer.minimize()">Minimizar ⌄</button>
      <div class="rest-title">{{ timer.finished() ? 'Descanso terminado' : 'Descanso' }}</div>
      <div class="ring">
        <svg viewBox="0 0 280 280" aria-hidden="true">
          <circle class="ring-bg" cx="140" cy="140" r="124" />
          <circle class="ring-fg" cx="140" cy="140" r="124" [attr.stroke-dasharray]="timer.RING" [style.stroke-dashoffset]="timer.RING * (1 - timer.fraction())" transform="rotate(-90 140 140)" />
        </svg>
        <div class="ring-center">
          <div class="rest-num">{{ timer.text() }}</div>
          <div class="rest-unit">{{ timer.finished() ? 'a la siguiente serie' : 'restantes' }}</div>
        </div>
      </div>
      <div class="rest-ex">{{ timer.label() || 'Descanso libre' }}</div>
      <div class="rest-next">{{ timer.sub() || 'Respira · core activo' }}</div>
      <div class="rest-btns">
        <button (click)="timer.adjust(-15)" aria-label="Restar 15 segundos">−15s</button>
        <button (click)="timer.adjust(15)" aria-label="Sumar 15 segundos">+15s</button>
      </div>
      <button class="rest-skip" (click)="timer.stop()">{{ timer.finished() ? '▶ Continuar' : 'Saltar descanso →' }}</button>
    </div>

    <div class="toast" [class.show]="toast.show()" role="status">{{ toast.msg() }}</div>
  `,
})
export class App {
  readonly timer = inject(TimerService);
  readonly toast = inject(ToastService);
  readonly api = inject(ApiService);
  private router = inject(Router);
  readonly showNav = signal(false);
  constructor() {
    this.router.events.subscribe(e => { if (e instanceof NavigationEnd) this.showNav.set(!e.urlAfterRedirects.startsWith('/login')); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') this.timer.minimize(); });
  }
}

import { Component, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { BreakpointObserver } from '@angular/cdk/layout';
import { map } from 'rxjs';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatListModule } from '@angular/material/list';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatTabsModule } from '@angular/material/tabs';
import { MatIconModule, MatIconRegistry } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatDialog } from '@angular/material/dialog';
import { TimerService } from './core/timer.service';
import { ApiService } from './core/api.service';
import { AuthService } from './core/auth.service';
import { PasswordDialog } from './account/password-dialog';
import { PasskeysDialog } from './account/passkeys-dialog';

const TITLES: [string, string][] = [['/rutina', 'Rutina L5-S1'], ['/salud', 'Salud y alimentación'], ['/productos', 'Productos y precios'], ['/comparar', 'Comparar'], ['/ejercicios', 'Ejercicios L5-S1'], ['/registrar/chat', 'Registrar escribiendo'], ['/registrar', 'Registrar'], ['/progreso', 'Progreso']];

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, MatSidenavModule, MatListModule, MatToolbarModule, MatTabsModule, MatIconModule, MatButtonModule, MatMenuModule, MatProgressSpinnerModule],
  template: `
    <mat-sidenav-container class="shell" autosize>
      <mat-sidenav class="side-nav" mode="side" [opened]="showNav() && desktop()" [disableClose]="true">
        <div class="title-m" style="padding:20px 16px 8px">Rutina L5-S1</div>
        <mat-nav-list>
          <a mat-list-item routerLink="/rutina" routerLinkActive #s1="routerLinkActive" [activated]="s1.isActive"><mat-icon matListItemIcon>fitness_center</mat-icon><span matListItemTitle>Rutina</span></a>
          <a mat-list-item routerLink="/ejercicios" routerLinkActive #s4="routerLinkActive" [activated]="s4.isActive"><mat-icon matListItemIcon>menu_book</mat-icon><span matListItemTitle>Ejercicios</span></a>
          <a mat-list-item routerLink="/salud" routerLinkActive #s2="routerLinkActive" [activated]="s2.isActive"><mat-icon matListItemIcon>restaurant</mat-icon><span matListItemTitle>Salud</span></a>
          <a mat-list-item routerLink="/productos" routerLinkActive #s3="routerLinkActive" [activated]="s3.isActive || isCompare()"><mat-icon matListItemIcon>shopping_cart</mat-icon><span matListItemTitle>Productos</span></a>
          <a mat-list-item routerLink="/registrar" routerLinkActive #s5="routerLinkActive" [activated]="s5.isActive"><mat-icon matListItemIcon>add_a_photo</mat-icon><span matListItemTitle>Registrar</span></a>
        </mat-nav-list>
      </mat-sidenav>
      <mat-sidenav-content>
        @if (showNav()) {
          <mat-toolbar class="sticky">
            <span>{{ title() }}</span>
            <span class="spacer"></span>
            @if (api.pending() > 0 || !api.online()) {
              <mat-icon class="warn" [attr.aria-label]="'Sin conexión, ' + api.pending() + ' cambios por subir'">cloud_off</mat-icon>
              <span class="muted" style="margin:0 8px 0 4px">{{ api.pending() }}</span>
            }
            <button matIconButton [matMenuTriggerFor]="account" aria-label="Cuenta"><mat-icon>account_circle</mat-icon></button>
            <mat-menu #account="matMenu">
              <div class="muted" style="padding:8px 16px">Sesión: {{ auth.username() }}</div>
              <button mat-menu-item (click)="passkeys()"><mat-icon>fingerprint</mat-icon>Ingreso con huella</button>
              <button mat-menu-item (click)="changePassword()"><mat-icon>key</mat-icon>Cambiar contraseña</button>
              <button mat-menu-item (click)="auth.logout(true)"><mat-icon>devices</mat-icon>Cerrar sesión en todos</button>
              <button mat-menu-item (click)="auth.logout()"><mat-icon>logout</mat-icon>Cerrar sesión</button>
            </mat-menu>
          </mat-toolbar>
        }

        <router-outlet />
      </mat-sidenav-content>
    </mat-sidenav-container>

    @if (showNav() && !desktop()) {
      <nav mat-tab-nav-bar class="bottom-nav" [tabPanel]="panel" mat-stretch-tabs="true" [disablePagination]="true">
        <a mat-tab-link routerLink="/rutina" routerLinkActive #r1="routerLinkActive" [active]="r1.isActive"><mat-icon>fitness_center</mat-icon>Rutina</a>
        <a mat-tab-link routerLink="/ejercicios" routerLinkActive #r4="routerLinkActive" [active]="r4.isActive"><mat-icon>menu_book</mat-icon>Ejercicios</a>
        <a mat-tab-link routerLink="/salud" routerLinkActive #r2="routerLinkActive" [active]="r2.isActive"><mat-icon>restaurant</mat-icon>Salud</a>
        <a mat-tab-link routerLink="/productos" routerLinkActive #r3="routerLinkActive" [active]="r3.isActive || isCompare()"><mat-icon>shopping_cart</mat-icon>Productos</a>
        <a mat-tab-link routerLink="/registrar" routerLinkActive #r5="routerLinkActive" [active]="r5.isActive"><mat-icon>add_a_photo</mat-icon>Registrar</a>
      </nav>
      <mat-tab-nav-panel #panel></mat-tab-nav-panel>
    }

    @if (timer.open()) {
      <div class="rest-overlay" role="dialog" aria-live="polite" aria-label="Descanso">
        <div class="row full" style="max-width:420px">
          <span class="title-m muted">{{ timer.finished() ? 'Descanso terminado' : 'Descanso' }}</span>
          <span class="spacer"></span>
          <button matButton="outlined" (click)="timer.minimize()"><mat-icon>expand_more</mat-icon>Minimizar</button>
        </div>
        <div class="rest-ring">
          <mat-progress-spinner mode="determinate" [diameter]="ringSize" [strokeWidth]="8"
            [value]="timer.finished() ? 100 : timer.fraction() * 100" [color]="timer.phase() === 'warn' ? 'warn' : 'primary'" />
          <div class="center">
            <div class="time" [class.warn]="timer.phase() === 'warn'" [class.good]="timer.finished()">{{ timer.text() }}</div>
            <div class="muted">{{ timer.finished() ? 'a la siguiente serie' : 'restantes' }}</div>
          </div>
        </div>
        <div class="title-l">{{ timer.label() || 'Descanso libre' }}</div>
        <div class="muted">{{ timer.sub() || 'Respira · core activo' }}</div>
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
export class App {
  readonly timer = inject(TimerService);
  readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  private router = inject(Router);
  private dialog = inject(MatDialog);
  readonly showNav = signal(false);
  readonly title = signal('');
  readonly isCompare = signal(false);
  /** Pantalla grande (≥ 960 px): menú lateral y vistas en columnas. */
  readonly desktop = toSignal(inject(BreakpointObserver).observe('(min-width: 960px)').pipe(map(r => r.matches)), { initialValue: window.innerWidth >= 960 });
  readonly ringSize = Math.min(window.innerWidth * 0.75, window.innerHeight * 0.42, 380);

  constructor() {
    effect(() => document.body.classList.toggle('desktop', this.desktop()));
    inject(MatIconRegistry).setDefaultFontSetClass('material-symbols-outlined');
    this.router.events.subscribe(e => {
      if (!(e instanceof NavigationEnd)) return;
      const url = e.urlAfterRedirects;
      this.showNav.set(!url.startsWith('/login') && !url.startsWith('/entrenar'));
      this.isCompare.set(url.startsWith('/comparar'));
      this.title.set(TITLES.find(([p]) => url.startsWith(p))?.[1] || '');
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') this.timer.minimize(); });
  }
  changePassword() { this.dialog.open(PasswordDialog, { width: '420px' }); }
  passkeys() { this.dialog.open(PasskeysDialog, { width: '480px' }); }
}

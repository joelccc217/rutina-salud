import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { AuthService } from '../core/auth.service';

@Component({
  selector: 'app-login',
  imports: [FormsModule, MatCardModule, MatFormFieldModule, MatInputModule, MatButtonModule, MatIconModule, MatProgressBarModule],
  template: `
    <div class="login-wrap">
      <mat-card appearance="outlined">
        @if (busy()) { <mat-progress-bar mode="indeterminate" /> }
        <mat-card-header>
          <mat-icon mat-card-avatar>fitness_center</mat-icon>
          <mat-card-title>Rutina L5-S1</mat-card-title>
          <mat-card-subtitle>Entrena, come y compara</mat-card-subtitle>
        </mat-card-header>
        @if (offer()) {
          <mat-card-content>
            <p><strong>¿Entrar con tu huella la próxima vez?</strong></p>
            <p class="muted">Usa la huella, el rostro o el bloqueo de pantalla de este celular. La contraseña sigue sirviendo.</p>
            @if (err()) { <p class="warn">{{ err() }}</p> }
          </mat-card-content>
          <mat-card-actions align="end">
            <button matButton type="button" (click)="skip()">Ahora no</button>
            <button matButton="filled" type="button" (click)="enable()" [disabled]="busy()"><mat-icon>fingerprint</mat-icon>Activar</button>
          </mat-card-actions>
        } @else {
        @if (auth.passkeySupported) {
          <mat-card-content>
            <button matButton="filled" type="button" class="full" (click)="biometric()" [disabled]="busy()"><mat-icon>fingerprint</mat-icon>Entrar con huella o rostro</button>
            <p class="muted" style="text-align:center;margin:12px 0 0">o con tu contraseña</p>
          </mat-card-content>
        }
        <form (ngSubmit)="submit()">
          <mat-card-content>
            <mat-form-field class="full">
              <mat-label>Usuario</mat-label>
              <input matInput name="username" autocomplete="username" autocapitalize="none" [(ngModel)]="username" required>
              <mat-icon matPrefix>person</mat-icon>
            </mat-form-field>
            <mat-form-field class="full">
              <mat-label>Contraseña</mat-label>
              <input matInput name="password" [type]="show() ? 'text' : 'password'" autocomplete="current-password" [(ngModel)]="password" required>
              <mat-icon matPrefix>lock</mat-icon>
              <button matIconButton matSuffix type="button" (click)="show.set(!show())" [attr.aria-label]="show() ? 'Ocultar' : 'Mostrar'">
                <mat-icon>{{ show() ? 'visibility_off' : 'visibility' }}</mat-icon>
              </button>
            </mat-form-field>
            @if (err()) { <p class="warn">{{ err() }}</p> }
          </mat-card-content>
          <mat-card-actions align="end">
            <button [matButton]="auth.passkeySupported ? 'tonal' : 'filled'" type="submit" [disabled]="busy()">Entrar</button>
          </mat-card-actions>
        </form>
        }
      </mat-card>
    </div>`,
})
export class Login {
  readonly auth = inject(AuthService);
  private router = inject(Router);
  username = '';
  password = '';
  readonly err = signal('');
  readonly busy = signal(false);
  readonly show = signal(false);
  readonly offer = signal(false);

  constructor() {
    // Si en este celular ya se activó, pide la huella al abrir (en Android no necesita toque previo).
    const loggedOut = sessionStorage.getItem('loggedOut'); sessionStorage.removeItem('loggedOut');
    if (this.auth.passkeySupported && this.auth.passkeyHere === 'on' && !loggedOut) this.biometric(true);
  }

  async submit() {
    this.err.set(''); this.busy.set(true);
    try {
      await this.auth.login(this.username, this.password);
      // Ofrece activar la huella una sola vez por dispositivo.
      if (!this.auth.passkeyHere && await this.auth.platformAvailable()) this.offer.set(true);
      else this.router.navigateByUrl('/');
    }
    catch (e: any) { this.err.set(e?.status ? e.message : 'Sin conexión'); }
    finally { this.busy.set(false); }
  }
  async biometric(auto = false) {
    this.err.set(''); this.busy.set(true);
    try { await this.auth.loginWithPasskey(); this.router.navigateByUrl('/'); }
    catch (e: any) { if (!e?.cancelled && !auto) this.err.set(e?.message || 'Sin conexión'); }
    finally { this.busy.set(false); }
  }
  async enable() {
    this.err.set(''); this.busy.set(true);
    try { await this.auth.registerPasskey(); this.router.navigateByUrl('/'); }
    catch (e: any) { if (!e?.cancelled) this.err.set(e?.message || 'Sin conexión'); else this.skip(); }
    finally { this.busy.set(false); }
  }
  skip() { this.auth.passkeyHere = 'no'; this.router.navigateByUrl('/'); }
}

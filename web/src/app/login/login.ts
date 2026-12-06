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
            <button matButton="filled" type="submit" [disabled]="busy()">Entrar</button>
          </mat-card-actions>
        </form>
      </mat-card>
    </div>`,
})
export class Login {
  private auth = inject(AuthService);
  private router = inject(Router);
  username = '';
  password = '';
  readonly err = signal('');
  readonly busy = signal(false);
  readonly show = signal(false);
  async submit() {
    this.err.set(''); this.busy.set(true);
    try { await this.auth.login(this.username, this.password); this.router.navigateByUrl('/'); }
    catch (e: any) { this.err.set(e?.status ? e.message : 'Sin conexión'); }
    finally { this.busy.set(false); }
  }
}

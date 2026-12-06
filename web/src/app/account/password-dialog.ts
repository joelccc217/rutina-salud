import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { AuthService } from '../core/auth.service';
import { ToastService } from '../core/toast.service';

@Component({
  selector: 'app-password-dialog',
  imports: [FormsModule, MatDialogModule, MatFormFieldModule, MatInputModule, MatButtonModule],
  template: `
    <h2 mat-dialog-title>Cambiar contraseña</h2>
    <form (ngSubmit)="save()">
      <mat-dialog-content>
        <mat-form-field class="full"><mat-label>Contraseña actual</mat-label>
          <input matInput type="password" name="cur" autocomplete="current-password" [(ngModel)]="current" required></mat-form-field>
        <mat-form-field class="full"><mat-label>Nueva contraseña</mat-label>
          <input matInput type="password" name="nxt" autocomplete="new-password" minlength="8" [(ngModel)]="next" required>
          <mat-hint>Mínimo 8 caracteres</mat-hint></mat-form-field>
        <mat-form-field class="full"><mat-label>Repite la nueva</mat-label>
          <input matInput type="password" name="rep" autocomplete="new-password" [(ngModel)]="repeat" required></mat-form-field>
        @if (err()) { <p class="warn">{{ err() }}</p> }
        <p class="muted">Al cambiarla se cierran las sesiones en tus otros dispositivos.</p>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button matButton type="button" mat-dialog-close>Cancelar</button>
        <button matButton="filled" type="submit" [disabled]="busy()">Guardar</button>
      </mat-dialog-actions>
    </form>`,
})
export class PasswordDialog {
  private auth = inject(AuthService);
  private toast = inject(ToastService);
  private ref = inject(MatDialogRef<PasswordDialog>);
  current = ''; next = ''; repeat = '';
  readonly err = signal('');
  readonly busy = signal(false);
  async save() {
    this.err.set('');
    if (this.next.length < 8) return this.err.set('La nueva contraseña debe tener al menos 8 caracteres');
    if (this.next !== this.repeat) return this.err.set('Las contraseñas no coinciden');
    this.busy.set(true);
    try { await this.auth.changePassword(this.current, this.next); this.toast.say('Contraseña actualizada'); this.ref.close(); }
    catch (e: any) { this.err.set(e?.message || 'Sin conexión'); }
    finally { this.busy.set(false); }
  }
}

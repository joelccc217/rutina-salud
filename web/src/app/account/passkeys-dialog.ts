import { Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { MatDialogModule } from '@angular/material/dialog';
import { MatListModule } from '@angular/material/list';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { AuthService, Passkey } from '../core/auth.service';
import { ToastService } from '../core/toast.service';

@Component({
  selector: 'app-passkeys-dialog',
  imports: [DatePipe, MatDialogModule, MatListModule, MatButtonModule, MatIconModule, MatProgressBarModule],
  template: `
    <h2 mat-dialog-title>Ingreso con huella o rostro</h2>
    @if (busy()) { <mat-progress-bar mode="indeterminate" /> }
    <mat-dialog-content>
      <p class="muted">Entra a la app con la huella, el rostro o el bloqueo de pantalla del celular. Tu contraseña sigue funcionando como respaldo.</p>
      @if (!auth.passkeySupported) {
        <p class="warn">Este navegador no admite passkeys.</p>
      }
      <mat-list>
        @for (p of list(); track p.id) {
          <mat-list-item>
            <mat-icon matListItemIcon>{{ p.name.startsWith('Android') || p.name.startsWith('iPhone') ? 'smartphone' : 'computer' }}</mat-icon>
            <span matListItemTitle>{{ p.name }}</span>
            <span matListItemLine>{{ p.lastUsed ? 'Usado ' + (p.lastUsed | date: 'd/M HH:mm') : 'Agregado ' + (p.createdAt | date: 'd/M/yy') }}</span>
            <span matListItemMeta>
              <button matIconButton (click)="rename(p)" aria-label="Renombrar"><mat-icon>edit</mat-icon></button>
              <button matIconButton (click)="remove(p)" aria-label="Quitar"><mat-icon>delete</mat-icon></button>
            </span>
          </mat-list-item>
        } @empty {
          @if (loaded()) { <p class="muted">Aún no hay dispositivos registrados.</p> }
        }
      </mat-list>
      @if (err()) { <p class="warn">{{ err() }}</p> }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button matButton mat-dialog-close>Cerrar</button>
      <button matButton="filled" (click)="add()" [disabled]="busy() || !auth.passkeySupported"><mat-icon>fingerprint</mat-icon>Activar en este dispositivo</button>
    </mat-dialog-actions>`,
})
export class PasskeysDialog {
  readonly auth = inject(AuthService);
  private toast = inject(ToastService);
  readonly list = signal<Passkey[]>([]);
  readonly loaded = signal(false);
  readonly busy = signal(false);
  readonly err = signal('');

  constructor() { this.load(); }

  async load() {
    try { this.list.set(await this.auth.listPasskeys()); } catch (e: any) { this.err.set(e?.message || 'Sin conexión'); }
    this.loaded.set(true);
  }
  async add() {
    this.err.set(''); this.busy.set(true);
    try { await this.auth.registerPasskey(); this.toast.say('Listo: ya puedes entrar con tu huella'); await this.load(); }
    catch (e: any) { if (!e?.cancelled) this.err.set(e?.message || 'Sin conexión'); }
    finally { this.busy.set(false); }
  }
  async rename(p: Passkey) {
    const name = prompt('Nombre del dispositivo', p.name)?.trim();
    if (!name || name === p.name) return;
    try { await this.auth.renamePasskey(p.id, name); await this.load(); } catch (e: any) { this.err.set(e?.message || 'Sin conexión'); }
  }
  async remove(p: Passkey) {
    if (!confirm(`¿Quitar "${p.name}"? Ese dispositivo tendrá que entrar con contraseña.`)) return;
    try { await this.auth.deletePasskey(p.id); this.toast.say('Dispositivo quitado'); await this.load(); }
    catch (e: any) { this.err.set(e?.message || 'Sin conexión'); }
  }
}

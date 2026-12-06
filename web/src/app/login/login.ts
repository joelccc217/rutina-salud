import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ApiService } from '../core/api.service';

@Component({
  selector: 'app-login',
  imports: [FormsModule],
  template: `
    <div class="login">
      <form (ngSubmit)="submit()">
        <h1>Rutina L5-S1</h1>
        <p class="muted">Entrena, come y compara. Todo en un lugar.</p>
        <input class="inp" style="height:52px" type="password" name="pw" placeholder="Contraseña" autocomplete="current-password" [(ngModel)]="pw" autofocus required>
        <button class="btn-primary" style="height:52px" type="submit" [disabled]="busy()">{{ busy() ? 'Entrando…' : 'Entrar' }}</button>
        <p class="muted" style="color:var(--danger);min-height:1.2em">{{ err() }}</p>
      </form>
    </div>`,
})
export class Login {
  private api = inject(ApiService);
  private router = inject(Router);
  pw = '';
  readonly err = signal('');
  readonly busy = signal(false);
  async submit() {
    this.err.set(''); this.busy.set(true);
    try { await this.api.post('/api/login', { password: this.pw }); this.router.navigateByUrl('/'); }
    catch (e: any) { this.err.set(e?.status ? e.message : 'Sin conexión'); }
    finally { this.busy.set(false); }
  }
}

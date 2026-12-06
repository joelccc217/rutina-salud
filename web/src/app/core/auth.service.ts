import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ApiService } from './api.service';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private api = inject(ApiService);
  private router = inject(Router);
  readonly username = signal<string>(localStorage.getItem('username') || '');

  async login(username: string, password: string) {
    const r = await this.api.post<{ username: string }>('/api/login', { username, password });
    this.setUser(r.username);
  }
  setUser(u: string) { this.username.set(u); localStorage.setItem('username', u); }
  async logout(all = false) {
    try { await this.api.post(all ? '/api/account/logout-all' : '/api/logout'); } catch { /* sin señal */ }
    // Borra copias locales (datos de salud) al salir.
    Object.keys(localStorage).filter(k => k.startsWith('cache:') || k === 'username').forEach(k => localStorage.removeItem(k));
    this.username.set('');
    this.router.navigateByUrl('/login');
  }
  changePassword(current: string, next: string) {
    return this.api.post('/api/account/password', { current, next });
  }
}

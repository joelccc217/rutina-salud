import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ApiService } from './api.service';
import { browserSupportsWebAuthn, platformAuthenticatorIsAvailable, startAuthentication, startRegistration } from '@simplewebauthn/browser';

export interface Passkey { id: string; name: string; createdAt: string; lastUsed: string | null; synced: boolean }

/** Mensaje claro cuando el usuario cancela o el celular no permite la operación. */
function webauthnError(e: any): Error {
  if (e?.name === 'NotAllowedError' || e?.name === 'AbortError') return Object.assign(new Error('Cancelado'), { cancelled: true });
  if (e?.name === 'InvalidStateError') return new Error('Este dispositivo ya está registrado');
  if (e?.name === 'SecurityError') return new Error('La biometría necesita HTTPS y el dominio correcto');
  return e instanceof Error ? e : new Error('No se pudo usar la biometría');
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private api = inject(ApiService);
  private router = inject(Router);
  readonly username = signal<string>(localStorage.getItem('username') || '');

  async login(username: string, password: string) {
    const r = await this.api.post<{ username: string }>('/api/login', { username, password });
    this.setUser(r.username);
  }
  /** Hay WebAuthn en este navegador (para mostrar el botón de huella). */
  readonly passkeySupported = browserSupportsWebAuthn();
  /** Este dispositivo tiene huella/rostro/bloqueo de pantalla disponible para passkeys. */
  platformAvailable() { return this.passkeySupported ? platformAuthenticatorIsAvailable().catch(() => false) : Promise.resolve(false); }
  /** Marca local: en este dispositivo ya se activó (o se rechazó) el ingreso con huella. */
  get passkeyHere() { return localStorage.getItem('passkey') || ''; }
  set passkeyHere(v: string) { localStorage.setItem('passkey', v); }

  async loginWithPasskey() {
    const optionsJSON = await this.api.post('/api/passkey/login/options');
    let response;
    try { response = await startAuthentication({ optionsJSON }); } catch (e) { throw webauthnError(e); }
    const r = await this.api.post<{ username: string }>('/api/passkey/login/verify', { response });
    this.passkeyHere = 'on';
    this.setUser(r.username);
  }
  async registerPasskey(name?: string) {
    const optionsJSON = await this.api.post('/api/passkeys/register/options');
    let response;
    try { response = await startRegistration({ optionsJSON }); } catch (e) { throw webauthnError(e); }
    const p = await this.api.post<Passkey>('/api/passkeys/register/verify', { response, name });
    this.passkeyHere = 'on';
    return p;
  }
  listPasskeys() { return this.api.get<Passkey[]>('/api/passkeys'); }
  renamePasskey(id: string, name: string) { return this.api.put<Passkey>('/api/passkeys/' + encodeURIComponent(id), { name }); }
  deletePasskey(id: string) { return this.api.del('/api/passkeys/' + encodeURIComponent(id)); }

  setUser(u: string) { this.username.set(u); localStorage.setItem('username', u); }
  async logout(all = false) {
    try { await this.api.post(all ? '/api/account/logout-all' : '/api/logout'); } catch { /* sin señal */ }
    // Borra copias locales (datos de salud) al salir.
    Object.keys(localStorage).filter(k => k.startsWith('cache:') || k === 'username').forEach(k => localStorage.removeItem(k));
    this.username.set('');
    sessionStorage.setItem('loggedOut', '1'); // no pedir la huella apenas se cierra sesión
    this.router.navigateByUrl('/login');
  }
  changePassword(current: string, next: string) {
    return this.api.post('/api/account/password', { current, next });
  }
}

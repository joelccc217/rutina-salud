import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

/** Sin señal deja pasar si ya hubo sesión (la app funciona offline); con señal y sin sesión, va al login. */
export const authGuard: CanActivateFn = async () => {
  const router = inject(Router);
  const auth = inject(AuthService);
  try {
    const r = await fetch('/api/me', { credentials: 'same-origin' });
    if (r.status === 401) return router.parseUrl('/login');
    if (r.ok) auth.setUser((await r.json()).username);
    return true;
  } catch {
    return auth.username() ? true : router.parseUrl('/login');
  }
};

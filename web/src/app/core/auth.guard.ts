import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

/** Sin señal deja pasar (la app funciona offline); con señal y sin sesión, va al login. */
export const authGuard: CanActivateFn = async () => {
  const router = inject(Router);
  try {
    const r = await fetch('/api/me', { credentials: 'same-origin' });
    return r.status === 401 ? router.parseUrl('/login') : true;
  } catch {
    return true;
  }
};

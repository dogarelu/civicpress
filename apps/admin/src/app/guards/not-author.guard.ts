import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthStore } from '../services/auth.store';

/** Authors only write articles. Profile and notification screens stay closed. */
export const notAuthorGuard: CanActivateFn = async () => {
  const auth = inject(AuthStore);
  const router = inject(Router);
  const user = await auth.hydrate();
  if (!user) {
    return router.parseUrl('/login');
  }
  if (user.role === 'AUTHOR') {
    return router.parseUrl('/posts');
  }
  return true;
};

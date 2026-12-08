import { Routes } from '@angular/router';
import { authGuard } from './core/auth.guard';

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./login/login').then(m => m.Login) },
  {
    path: '',
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'rutina' },
      { path: 'rutina', loadComponent: () => import('./routine/routine').then(m => m.Routine) },
      { path: 'progreso', loadComponent: () => import('./routine/progress').then(m => m.Progress) },
      { path: 'entrenar/:d', loadComponent: () => import('./routine/workout').then(m => m.Workout) },
      { path: 'entrenar', loadComponent: () => import('./routine/workout').then(m => m.Workout) },
      { path: 'salud', loadComponent: () => import('./health/health').then(m => m.Health) },
      { path: 'productos', loadComponent: () => import('./products/products').then(m => m.Products) },
      { path: 'productos/importar', loadComponent: () => import('./products/label-import').then(m => m.LabelImport) },
      { path: 'productos/:id', loadComponent: () => import('./products/product-edit').then(m => m.ProductEdit) },
      { path: 'ejercicios', loadComponent: () => import('./exercises/exercises').then(m => m.Exercises) },
      { path: 'registrar', loadComponent: () => import('./inbox/inbox').then(m => m.Inbox) },
      { path: 'registrar/chat', loadComponent: () => import('./chat/chat').then(m => m.Chat) },
      { path: 'registrar/:id', loadComponent: () => import('./inbox/transcribe').then(m => m.Transcribe) },
      { path: 'comparar', loadComponent: () => import('./products/compare').then(m => m.Compare) },
    ],
  },
  { path: '**', redirectTo: 'rutina' },
];

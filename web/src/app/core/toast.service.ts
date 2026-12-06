import { Injectable, inject } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';

@Injectable({ providedIn: 'root' })
export class ToastService {
  private snack = inject(MatSnackBar);
  say(m: string, ms = 2500) {
    this.snack.open(m, 'OK', { duration: ms, verticalPosition: 'top' });
  }
}

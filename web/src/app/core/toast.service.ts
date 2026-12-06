import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly msg = signal('');
  readonly show = signal(false);
  private h: any;
  say(m: string, ms = 2400) {
    this.msg.set(m); this.show.set(true);
    clearTimeout(this.h);
    this.h = setTimeout(() => this.show.set(false), ms);
  }
}

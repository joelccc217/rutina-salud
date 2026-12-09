import { Injectable, signal, computed } from '@angular/core';
import { pad } from './util';

const mmss = (sec: number) => `${pad(Math.floor(sec / 60))}:${pad(sec % 60)}`;

/** Temporizador de descanso global (sigue corriendo aunque cambies de pantalla). */
@Injectable({ providedIn: 'root' })
export class TimerService {
  readonly RING = 779;
  readonly active = signal(false);
  readonly open = signal(false);
  readonly finished = signal(false);
  readonly remaining = signal(0);
  readonly fraction = signal(1);
  readonly label = signal('');
  readonly sub = signal('');
  /** Aumenta con cada descanso iniciado (para saber a qué serie corresponde la información mostrada). */
  readonly run = signal(0);
  readonly phase = computed(() => (this.finished() ? 'done' : this.remaining() <= 10 && this.active() ? 'warn' : 'rest'));
  readonly text = computed(() => (this.finished() ? '¡YA!' : this.active() ? mmss(this.remaining()) : '00:00'));

  private interval: any = null;
  private endTime = 0;
  private totalSecs = 0;
  private lastSec = -1;
  private audio: AudioContext | null = null;
  private wake: any = null;
  private pushed = false;

  constructor() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') { this.cancelPush(); if (this.interval) { this.lastSec = -1; this.tick(); this.lock(); } }
      else if (this.interval) this.schedulePush();
    });
  }

  private tone(freq: number, start: number, dur: number, vol: number) {
    try {
      this.audio = this.audio || new (window.AudioContext || (window as any).webkitAudioContext)();
      const a = this.audio!, o = a.createOscillator(), g = a.createGain();
      o.frequency.value = freq; o.connect(g); g.connect(a.destination);
      const t0 = a.currentTime + start;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.start(t0); o.stop(t0 + dur + 0.02);
    } catch { /* sin audio */ }
  }
  /** Con la app minimizada o la pantalla apagada el aviso llega como notificación push desde el servidor. */
  private schedulePush() {
    const body = [this.label(), this.sub()].filter(Boolean).join(' · ') || 'A la siguiente serie';
    this.send('/api/push/rest', { at: this.endTime, title: '¡Descanso terminado!', body, url: location.pathname });
    this.pushed = true;
  }
  private cancelPush() { if (this.pushed) { this.pushed = false; this.send('/api/push/rest/cancel', {}); } }
  private send(url: string, body: unknown) {
    try { fetch(url, { method: 'POST', keepalive: true, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {}); } catch { /* */ }
  }

  private beep() { this.tone(880, 0, 0.18, 0.3); this.tone(1175, 0.25, 0.18, 0.3); this.tone(1568, 0.5, 0.35, 0.3); }
  private async lock() { try { if ('wakeLock' in navigator && !this.wake) this.wake = await (navigator as any).wakeLock.request('screen'); } catch { /* */ } }
  private unlock() { try { if (this.wake) { this.wake.release(); this.wake = null; } } catch { /* */ } }

  private tick() {
    const left = Math.max(0, this.endTime - Date.now());
    const rem = Math.ceil(left / 1000);
    if (rem <= 0) { this.finish(); return; }
    this.fraction.set(Math.min(1, left / 1000 / this.totalSecs));
    if (rem !== this.lastSec) {
      this.lastSec = rem;
      this.remaining.set(rem);
      if (rem <= 3) this.tone(700, 0, 0.12, 0.25);
    }
  }

  start(seconds: number, label = '', sub = '') {
    clearInterval(this.interval);
    try { this.audio = this.audio || new (window.AudioContext || (window as any).webkitAudioContext)(); if (this.audio!.state === 'suspended') this.audio!.resume(); } catch { /* */ }
    this.active.set(true); this.finished.set(false);
    this.run.update(r => r + 1);
    this.label.set(label); this.sub.set(sub);
    this.totalSecs = seconds;
    this.endTime = Date.now() + seconds * 1000;
    this.lastSec = -1;
    this.fraction.set(1);
    this.open.set(true);
    this.lock();
    this.tick();
    this.interval = setInterval(() => this.tick(), 250);
  }

  adjust(delta: number) {
    if (!this.active()) return;
    if (!this.interval) { if (delta > 0) this.start(delta, this.label(), this.sub()); return; }
    this.endTime += delta * 1000;
    const left = Math.ceil((this.endTime - Date.now()) / 1000);
    if (left <= 0) { this.finish(); return; }
    this.totalSecs = Math.max(this.totalSecs, left);
    this.lastSec = -1;
    this.tick();
  }

  private finish() {
    clearInterval(this.interval); this.interval = null;
    this.finished.set(true); this.fraction.set(1); this.open.set(true);
    if (navigator.vibrate) navigator.vibrate([400, 150, 400, 150, 700]);
    this.beep(); setTimeout(() => this.beep(), 1100);
    this.unlock();
  }

  stop() {
    clearInterval(this.interval); this.interval = null;
    this.cancelPush();
    this.active.set(false); this.finished.set(false); this.open.set(false);
    this.unlock();
  }
  minimize() { this.open.set(false); }
  reopen() { if (this.active()) this.open.set(true); }
}

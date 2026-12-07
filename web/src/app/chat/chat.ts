import { Component, ElementRef, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatIconModule } from '@angular/material/icon';
import { MatChipsModule } from '@angular/material/chips';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatDialog } from '@angular/material/dialog';
import { TextFieldModule } from '@angular/cdk/text-field';
import { ApiService } from '../core/api.service';
import { ToastService } from '../core/toast.service';
import { scanBarcode } from '../core/barcode';
import { Product } from '../products/models';
import { DraftItem, ItemForm } from '../products/item-form';
import { soles } from '../core/util';
import { RouterLink } from '@angular/router';

interface Msg { from: 'me' | 'bot'; text: string; link?: { id: string; name: string }[] }
interface State { msgs: Msg[]; draft: DraftItem[]; missing: string[] }

const KEY = 'chat_state';
const HELLO: Msg = { from: 'bot', text: 'Escribe lo que encontraste, así: «yogur griego Gloria 1 kg 12.90 Plaza Vea oferta hasta 15/12». O escanea el código de barras. Para fotos usa Pendientes. Nada se guarda hasta que confirmes.' };

@Component({
  selector: 'app-chat',
  imports: [FormsModule, RouterLink, ItemForm, MatButtonModule, MatCardModule, MatFormFieldModule, MatInputModule, MatIconModule, MatChipsModule,
    MatProgressBarModule, MatTooltipModule, TextFieldModule],
  templateUrl: './chat.html',
  styles: `
    .msgs { display: flex; flex-direction: column; gap: 8px; }
    .msg { max-width: 85%; white-space: pre-line; }
    .msg.me { align-self: flex-end; }
    .msg.me mat-card { background: var(--mat-sys-primary-container); color: var(--mat-sys-on-primary-container); }
    .msg.bot { align-self: flex-start; }
    .msg mat-card-content { padding: 10px 14px !important; }
    .composer { position: sticky; bottom: calc(64px + env(safe-area-inset-bottom)); z-index: 4; background: var(--mat-sys-surface); padding-top: 8px; }
    :host-context(body.desktop) .composer { bottom: 0; padding-bottom: 12px; }
  `,
})
export class Chat implements OnInit {
  private api = inject(ApiService);
  private toast = inject(ToastService);
  private dialog = inject(MatDialog);
  private router = inject(Router);
  private bottom = viewChild<ElementRef<HTMLElement>>('bottom');

  readonly msgs = signal<Msg[]>([HELLO]);
  readonly draft = signal<DraftItem[]>([]);
  readonly missing = signal<string[]>([]);
  readonly busy = signal(false);
  readonly products = signal<Product[]>(this.api.cached<Product[]>('/api/products') || []);
  readonly stores = signal<string[]>([]);
  text = '';

  soles = soles;

  ngOnInit() {
    try {
      const s: State = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (s?.msgs?.length) { this.msgs.set(s.msgs); this.draft.set(s.draft || []); this.missing.set(s.missing || []); }
    } catch { /* */ }
    this.api.getCached<Product[]>('/api/products').then(p => p && this.products.set(p)).catch(() => {});
    this.api.get<{ name: string }[]>('/api/stores').then(s => this.stores.set(s.map(x => x.name))).catch(() => {});
    this.scroll();
  }
  private persist() {
    const msgs = this.msgs().slice(-40);
    localStorage.setItem(KEY, JSON.stringify({ msgs, draft: this.draft(), missing: this.missing() } satisfies State));
  }
  private scroll() { setTimeout(() => this.bottom()?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'end' }), 50); }
  private say(m: Msg) { this.msgs.update(x => [...x, m]); this.persist(); this.scroll(); }

  /* ---------- Código de barras ---------- */
  async scan() {
    const code = await scanBarcode(this.dialog);
    if (code) { this.text = `${this.text} Código de barras: ${code}`.trim(); this.send(); }
  }

  /* ---------- Enviar ---------- */
  async send() {
    const text = this.text.trim();
    if (!text || this.busy()) return;
    this.say({ from: 'me', text });
    this.text = '';
    this.busy.set(true);
    try {
      const r = await this.api.post<{ reply: string; items: DraftItem[]; missing: string[] }>('/api/chat/parse', { text, draft: this.draft() });
      if (r.items.length) this.draft.set(r.items);
      this.missing.set(r.missing || []);
      this.say({ from: 'bot', text: r.reply });
    } catch (e: any) {
      this.say({ from: 'bot', text: 'No pude procesarlo: ' + (e?.message || 'sin conexión') + '. Inténtalo de nuevo.' });
      this.text = text;
    } finally { this.busy.set(false); }
  }

  /* ---------- Borrador ---------- */
  setItem(i: number, it: DraftItem) { this.draft.update(d => d.map((x, j) => (j === i ? it : x))); this.persist(); }
  dropItem(i: number) { this.draft.update(d => d.filter((_, j) => j !== i)); this.persist(); }
  cancel() {
    this.draft.set([]); this.missing.set([]);
    this.say({ from: 'bot', text: 'Descartado. No se guardó nada.' });
  }
  async save() {
    const items = this.draft();
    const bad = items.find(i => !i.match_id && !String(i.name || '').trim());
    if (bad) { this.toast.say('Falta el nombre del producto'); return; }
    this.busy.set(true);
    try {
      const r = await this.api.post<{ saved: { id: string; name: string; price: number | null }[] }>('/api/chat/commit', { items });
      const last = items.find(i => i.store)?.store; if (last) localStorage.setItem('last_store', last);
      this.draft.set([]); this.missing.set([]);
      this.say({
        from: 'bot',
        text: 'Guardado: ' + r.saved.map(s => s.name + (s.price != null ? ' · ' + soles(s.price) : '')).join(', ') + '.',
        link: r.saved.map(s => ({ id: s.id, name: s.name })),
      });
      this.api.getCached<Product[]>('/api/products').then(p => p && this.products.set(p)).catch(() => {});
    } catch (e: any) { this.toast.say('No se pudo guardar: ' + (e?.message || 'sin conexión')); }
    finally { this.busy.set(false); }
  }
  open(id: string) { this.router.navigate(['/productos', id]); }
  clear() {
    if (!confirm('¿Borrar la conversación? Lo ya guardado se mantiene.')) return;
    this.msgs.set([HELLO]); this.draft.set([]); this.missing.set([]); this.persist();
  }
}

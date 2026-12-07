import { Component, ElementRef, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatIconModule } from '@angular/material/icon';
import { MatChipsModule } from '@angular/material/chips';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatDialog } from '@angular/material/dialog';
import { TextFieldModule } from '@angular/cdk/text-field';
import { ApiService } from '../core/api.service';
import { ToastService } from '../core/toast.service';
import { scanBarcode } from '../core/barcode';
import { NUTRI_FIELDS, Product } from '../products/models';
import { localDate, parseNum, shrinkImage, soles } from '../core/util';

type Kind = 'frente' | 'etiqueta' | 'precio' | 'otro';
export interface DraftItem {
  match_id: string | null; name: string; brand: string | null; category: string | null; unit: 'g' | 'ml'; barcode: string | null;
  kcal: number | null; protein: number | null; carbs: number | null; sugar: number | null; fat: number | null; sat_fat: number | null;
  fiber: number | null; sodium: number | null; serving_g: number | null; nutriscore?: string | null;
  price: number | null; qty: number | null; store: string | null; is_offer: boolean; offer_note: string | null;
  valid_until: string | null; date: string | null;
  photos: { file: string; kind: Kind }[];
  insight?: string | null; source?: string | null;
}
interface Msg { from: 'me' | 'bot'; text: string; photos?: string[]; mode?: string; link?: { id: string; name: string }[] }
interface State { msgs: Msg[]; draft: DraftItem[]; files: string[]; missing: string[] }

const KEY = 'chat_state';
const KIND_LABEL: Record<Kind, string> = { frente: 'Frente', etiqueta: 'Etiqueta', precio: 'Precio', otro: 'Otro' };
const HELLO: Msg = { from: 'bot', text: 'Cuéntame qué encontraste. Ej.: «yogur griego Gloria 1 kg S/ 12.90 en Plaza Vea, oferta hasta el domingo». También puedes mandar fotos del producto, la etiqueta o el precio, o escanear el código de barras. Nada se guarda hasta que confirmes.' };

@Component({
  selector: 'app-chat',
  imports: [FormsModule, MatButtonModule, MatCardModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatIconModule, MatChipsModule,
    MatCheckboxModule, MatAutocompleteModule, MatExpansionModule, MatProgressBarModule, MatTooltipModule, TextFieldModule],
  templateUrl: './chat.html',
  styles: `
    .msgs { display: flex; flex-direction: column; gap: 8px; }
    .msg { max-width: 85%; white-space: pre-line; }
    .msg.me { align-self: flex-end; }
    .msg.me mat-card { background: var(--mat-sys-primary-container); color: var(--mat-sys-on-primary-container); }
    .msg.bot { align-self: flex-start; }
    .msg mat-card-content { padding: 10px 14px !important; }
    .msg .pics { display: flex; gap: 6px; margin-top: 6px; flex-wrap: wrap; }
    .msg .pics img { width: 72px; height: 72px; object-fit: cover; border-radius: 8px; }
    .composer { position: sticky; bottom: calc(64px + env(safe-area-inset-bottom)); z-index: 4; background: var(--mat-sys-surface); padding-top: 8px; }
    :host-context(body.desktop) .composer { bottom: 0; padding-bottom: 12px; }
    .composer .pics { display: flex; gap: 6px; overflow-x: auto; }
    .composer .pics img { width: 56px; height: 56px; object-fit: cover; border-radius: 8px; }
    .item-photos { display: flex; gap: 8px; overflow-x: auto; padding: 4px 0; }
    .item-photos .ph { display: flex; flex-direction: column; gap: 4px; width: 96px; flex-shrink: 0; }
    .item-photos img { width: 96px; height: 96px; object-fit: cover; border-radius: 10px; }
    .insight { display: flex; gap: 8px; align-items: center; padding: 8px 12px; border-radius: 12px; background: var(--mat-sys-tertiary-container); color: var(--mat-sys-on-tertiary-container); }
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
  readonly files = signal<string[]>([]);       // fotos del borrador (en el servidor)
  readonly missing = signal<string[]>([]);
  readonly attach = signal<{ file: string; url: string }[]>([]);  // fotos por enviar
  readonly busy = signal(false);
  readonly uploading = signal(0);
  readonly ai = signal<boolean | null>(null);
  readonly products = signal<Product[]>(this.api.cached<Product[]>('/api/products') || []);
  readonly stores = signal<string[]>([]);
  readonly categories = computed(() => [...new Set(this.products().map(p => p.category).filter(Boolean) as string[])].sort());
  text = '';

  readonly fields = NUTRI_FIELDS;
  readonly kinds = Object.entries(KIND_LABEL) as [Kind, string][];
  soles = soles;

  ngOnInit() {
    try {
      const s: State = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (s?.msgs?.length) { this.msgs.set(s.msgs); this.draft.set(s.draft || []); this.files.set(s.files || []); this.missing.set(s.missing || []); }
    } catch { /* */ }
    this.api.get<{ ai: boolean }>('/api/chat/status').then(r => this.ai.set(r.ai)).catch(() => {});
    this.api.getCached<Product[]>('/api/products').then(p => p && this.products.set(p)).catch(() => {});
    this.api.get<{ name: string }[]>('/api/stores').then(s => this.stores.set(s.map(x => x.name))).catch(() => {});
    this.scroll();
  }
  private persist() {
    const msgs = this.msgs().slice(-40);
    localStorage.setItem(KEY, JSON.stringify({ msgs, draft: this.draft(), files: this.files(), missing: this.missing() } satisfies State));
  }
  private scroll() { setTimeout(() => this.bottom()?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'end' }), 50); }
  private say(m: Msg) { this.msgs.update(x => [...x, m]); this.persist(); this.scroll(); }

  /* ---------- Fotos y código ---------- */
  async pick(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const list = [...(input.files || [])].slice(0, 6); input.value = '';
    for (const f of list) {
      this.uploading.update(n => n + 1);
      try {
        const blob = await shrinkImage(f, 1568, 0.85);
        const fd = new FormData(); fd.append('photo', blob, 'foto.jpg');
        const r = await this.api.post<{ file: string }>('/api/chat/photo', fd);
        this.attach.update(a => [...a, { file: r.file, url: URL.createObjectURL(blob) }]);
      } catch (e: any) { this.toast.say('No se pudo subir la foto: ' + (e?.message || 'sin conexión')); }
      finally { this.uploading.update(n => n - 1); }
    }
  }
  unattach(i: number) { this.attach.update(a => a.filter((_, j) => j !== i)); }
  async scan() {
    const code = await scanBarcode(this.dialog);
    if (code) { this.text = `${this.text} Código de barras: ${code}`.trim(); this.send(); }
  }

  /* ---------- Enviar ---------- */
  async send() {
    const text = this.text.trim(), att = this.attach();
    if ((!text && !att.length) || this.busy() || this.uploading()) return;
    const files = [...this.files(), ...att.map(a => a.file)];
    this.say({ from: 'me', text, photos: att.map(a => '/uploads/chat/' + a.file) });
    this.text = ''; this.attach.set([]);
    this.busy.set(true);
    try {
      const r = await this.api.post<{ reply: string; items: DraftItem[]; missing: string[]; mode: string }>('/api/chat/parse', { text, files, draft: this.draft() });
      this.files.set(files);
      if (r.items.length) this.draft.set(r.items);
      this.missing.set(r.missing || []);
      this.say({ from: 'bot', text: r.reply, mode: r.mode });
    } catch (e: any) {
      this.say({ from: 'bot', text: 'No pude procesarlo: ' + (e?.message || 'sin conexión') + '. Inténtalo de nuevo.' });
      this.attach.set(att); this.text = text;
    } finally { this.busy.set(false); }
  }

  /* ---------- Borrador ---------- */
  upd(i: number, k: keyof DraftItem, v: any) { this.draft.update(d => d.map((x, j) => (j === i ? { ...x, [k]: v } : x))); this.persist(); }
  num(i: number, k: keyof DraftItem, v: string) { this.upd(i, k, parseNum(v)); }
  setMatch(i: number, id: string | null) {
    const p = this.products().find(x => x.id === id);
    this.draft.update(d => d.map((x, j) => (j !== i ? x : p ? { ...x, match_id: p.id, name: p.name, brand: p.brand, category: p.category, unit: p.unit } : { ...x, match_id: null })));
    this.persist();
  }
  setKind(i: number, file: string, kind: Kind) {
    this.draft.update(d => d.map((x, j) => (j !== i ? x : { ...x, photos: x.photos.map(p => (p.file === file ? { ...p, kind } : p)) })));
    this.persist();
  }
  dropPhoto(i: number, file: string) {
    this.draft.update(d => d.map((x, j) => (j !== i ? x : { ...x, photos: x.photos.filter(p => p.file !== file) })));
    this.persist();
  }
  dropItem(i: number) { this.draft.update(d => d.filter((_, j) => j !== i)); this.persist(); }
  matchName(id: string | null) { return this.products().find(p => p.id === id)?.name || ''; }
  perUnit(it: DraftItem) { return it.price != null && it.qty ? soles((it.price / it.qty) * 1000) + (it.unit === 'ml' ? '/L' : '/kg') : ''; }
  hasNutri(it: DraftItem) { return NUTRI_FIELDS.some(f => (it as any)[f.key] != null); }

  cancel() {
    this.draft.set([]); this.files.set([]); this.missing.set([]);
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
      this.draft.set([]); this.files.set([]); this.missing.set([]);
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
    this.msgs.set([HELLO]); this.draft.set([]); this.files.set([]); this.missing.set([]); this.persist();
  }
  today = localDate();
}

import { Component, ElementRef, OnInit, computed, inject, input, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { ApiService } from '../core/api.service';
import { ToastService } from '../core/toast.service';
import { DraftItem, ItemForm, emptyItem } from '../products/item-form';
import { Product } from '../products/models';
import { Capture, KINDS } from './inbox';

/** Transcribir un pendiente: la foto arriba (o a la izquierda) y el formulario al lado. */
@Component({
  selector: 'app-transcribe',
  imports: [RouterLink, ItemForm, MatButtonModule, MatButtonToggleModule, MatIconModule, MatProgressBarModule],
  styles: `
    .wrap { max-width: 1200px; margin: 0 auto; padding: 12px; display: flex; flex-direction: column; gap: 12px; }
    .tv { position: sticky; top: 64px; z-index: 3; background: var(--mat-sys-surface); }
    .frame { height: 42vh; overflow: auto; border-radius: 12px; background: #111; touch-action: pan-x pan-y; }
    .frame img { display: block; width: 100%; height: 100%; object-fit: contain; cursor: zoom-in; }
    .frame.zoom img { width: 260%; height: auto; max-width: none; object-fit: initial; cursor: zoom-out; }
    .thumbs { display: flex; gap: 6px; margin-top: 6px; overflow-x: auto; }
    .thumbs img { width: 56px; height: 56px; object-fit: cover; border-radius: 8px; opacity: .55; cursor: pointer; flex-shrink: 0; }
    .thumbs img.on { opacity: 1; outline: 2px solid var(--mat-sys-primary); }
    @media (min-width: 960px) {
      .wrap { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); align-items: start; gap: 24px; padding: 24px; }
      .tv { top: 24px; }
      .frame { height: calc(100vh - 140px); }
    }
  `,
  template: `
    @if (busy()) { <mat-progress-bar mode="indeterminate" class="sticky" /> }
    <div class="wrap">
      @if (cap(); as c) {
        <div class="tv">
          <div #frame class="frame" [class.zoom]="zoom()" (click)="toggleZoom($event)">
            <img [src]="'/uploads/inbox/' + c.photos[sel()].file" alt="Foto del pendiente">
          </div>
          <div class="thumbs">
            @for (p of c.photos; track p.file; let i = $index) {
              <img [src]="'/uploads/inbox/' + p.file" [class.on]="i === sel()" (click)="sel.set(i); zoom.set(false)" [alt]="kindLabel(p.kind)" [title]="kindLabel(p.kind)">
            }
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:12px">
          <div class="row"><a matButton routerLink="/registrar"><mat-icon>arrow_back</mat-icon>Pendientes</a><span class="spacer"></span>
            <span class="muted">Toca la foto para acercar</span></div>
          <app-item-form [(item)]="item" [products]="products()" [stores]="stores()" [expandNutri]="hasLabel()" />
          <div class="row">
            <button matButton="filled" class="grow" style="height:52px" (click)="save()" [disabled]="busy()"><mat-icon>check</mat-icon>Guardar producto</button>
          </div>
          <p class="muted">Las fotos pasan al producto y el pendiente sale de la bandeja.</p>
        </div>
      } @else {
        <p class="muted">Cargando…</p>
      }
    </div>
  `,
})
export class Transcribe implements OnInit {
  private api = inject(ApiService);
  private toast = inject(ToastService);
  private router = inject(Router);
  private frame = viewChild<ElementRef<HTMLElement>>('frame');
  readonly id = input<string>();
  readonly cap = signal<Capture | null>(null);
  readonly item = signal<DraftItem>(emptyItem());
  readonly sel = signal(0);
  readonly zoom = signal(false);
  readonly busy = signal(false);
  readonly products = signal<Product[]>(this.api.cached<Product[]>('/api/products') || []);
  readonly stores = signal<string[]>([]);
  readonly hasLabel = computed(() => !!this.cap()?.photos.some(p => p.kind === 'etiqueta'));

  async ngOnInit() {
    this.api.getCached<Product[]>('/api/products').then(p => p && this.products.set(p)).catch(() => {});
    this.api.get<{ name: string }[]>('/api/stores').then(s => this.stores.set(s.map(x => x.name))).catch(() => {});
    try {
      const c = await this.api.get<Capture>('/api/captures/' + this.id());
      this.cap.set(c);
      this.item.set({ ...emptyItem(), store: c.store, price: c.price, qty: c.qty, is_offer: c.is_offer, offer_note: c.offer_note,
        date: c.date, valid_until: c.valid_until, photos: c.photos });
      const label = c.photos.findIndex(p => p.kind === 'etiqueta');
      this.sel.set(label > 0 ? label : 0);
    } catch (e: any) { this.toast.say(e?.message || 'Sin conexión'); this.router.navigate(['/registrar']); }
  }
  kindLabel(k: string) { return KINDS.find(x => x[0] === k)?.[1] || k; }
  /** Acerca la foto en el punto tocado; otro toque la vuelve a ajustar. */
  toggleZoom(ev: MouseEvent) {
    const el = this.frame()?.nativeElement; if (!el) return;
    const r = el.getBoundingClientRect(), fx = (ev.clientX - r.left) / r.width, fy = (ev.clientY - r.top) / r.height;
    this.zoom.update(z => !z);
    if (this.zoom()) requestAnimationFrame(() => {
      el.scrollLeft = fx * el.scrollWidth - r.width / 2;
      el.scrollTop = fy * el.scrollHeight - r.height / 2;
    });
  }
  async save() {
    const it = this.item();
    if (!it.match_id && !it.name.trim()) { this.toast.say('Pon el nombre o elige un producto'); return; }
    this.busy.set(true);
    try {
      const r = await this.api.post<{ id: string; name: string }>(`/api/captures/${this.id()}/commit`, { item: it });
      if (it.store) localStorage.setItem('last_store', it.store);
      this.toast.say('Guardado: ' + r.name);
      const rest = (await this.api.getCached<Capture[]>('/api/captures').catch(() => null)) || [];
      if (!rest.length) { this.router.navigate(['/registrar'], { replaceUrl: true }); return; }
      await this.router.navigate(['/registrar', rest[0].id], { replaceUrl: true });   // siguiente pendiente
      this.cap.set(null); this.zoom.set(false);
      await this.ngOnInit();
    } catch (e: any) { this.toast.say('No se pudo guardar: ' + (e?.message || 'sin conexión')); }
    finally { this.busy.set(false); }
  }
}

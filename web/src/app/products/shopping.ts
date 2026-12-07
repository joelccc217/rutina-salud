import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { ApiService } from '../core/api.service';
import { ToastService } from '../core/toast.service';
import { Product } from './models';
import { soles } from '../core/util';

interface ShopItem { id: string; productId: string | null; name: string; qty: string | null; done: boolean; price: number | null; pack: number | null; store: string | null; unit: string | null }
interface Suggestion { productId: string; name: string; qty: string; store: string | null; cost: number | null }
const URL_ = '/api/shopping';

/** Lista de compras agrupada por la tienda donde cada producto te salió más barato (últimos 90 días). */
@Component({
  selector: 'app-shopping',
  imports: [FormsModule, MatButtonModule, MatCardModule, MatCheckboxModule, MatFormFieldModule, MatInputModule, MatIconModule, MatListModule, MatAutocompleteModule],
  template: `
    <div class="row" style="gap:8px">
      <mat-form-field class="grow" subscriptSizing="dynamic">
        <mat-label>Agregar</mat-label>
        <input matInput [matAutocomplete]="ac" [(ngModel)]="text" (keydown.enter)="add()" placeholder="Producto o cosa">
        <mat-autocomplete #ac="matAutocomplete" (optionSelected)="addProduct($event.option.value)">
          @for (p of matches(); track p.id) { <mat-option [value]="p">{{ p.name }}{{ p.brand ? ' · ' + p.brand : '' }}</mat-option> }
        </mat-autocomplete>
      </mat-form-field>
      <button matIconButton (click)="add()" aria-label="Agregar"><mat-icon>add</mat-icon></button>
    </div>

    <div class="row wrap">
      <button matButton="tonal" (click)="suggest()"><mat-icon>auto_awesome</mat-icon>Sugerir para 7 días</button>
      @if (doneCount()) { <button matButton (click)="clearDone()"><mat-icon>remove_done</mat-icon>Quitar comprados ({{ doneCount() }})</button> }
    </div>

    @if (suggestions().length) {
      <mat-card appearance="outlined">
        <mat-card-header><mat-icon mat-card-avatar>auto_awesome</mat-icon><mat-card-title>Según lo que comes</mat-card-title>
          <mat-card-subtitle>Últimos 14 días, para una semana</mat-card-subtitle></mat-card-header>
        <mat-card-content>
          <mat-list>
            @for (s of suggestions(); track s.productId) {
              <mat-list-item lines="2">
                <span matListItemTitle>{{ s.name }}</span>
                <span matListItemLine>{{ s.qty }}{{ s.store ? ' · ' + s.store : '' }}{{ s.cost != null ? ' · ≈ ' + soles(s.cost) : '' }}</span>
                <button matIconButton matListItemMeta (click)="takeSuggestion(s)" aria-label="Agregar a la lista"><mat-icon>add_shopping_cart</mat-icon></button>
              </mat-list-item>
            }
          </mat-list>
        </mat-card-content>
        <mat-card-actions><button matButton="tonal" (click)="takeAll()">Agregar todo</button><button matButton (click)="suggestions.set([])">Cerrar</button></mat-card-actions>
      </mat-card>
    }

    @for (g of groups(); track g.store) {
      <div class="row" style="margin-top:8px"><mat-icon>storefront</mat-icon><span class="title-m grow">{{ g.store }}</span>
        @if (g.total) { <span class="muted num">≈ {{ soles(g.total) }}</span> }</div>
      <mat-list>
        @for (it of g.items; track it.id) {
          <mat-list-item lines="2">
            <mat-checkbox matListItemIcon [checked]="it.done" (change)="toggle(it, $event.checked)" [attr.aria-label]="it.name" />
            <span matListItemTitle [style.text-decoration]="it.done ? 'line-through' : ''">{{ it.name }}</span>
            <span matListItemLine>{{ it.qty || '' }}{{ it.qty && it.price != null ? ' · ' : '' }}{{ it.price != null ? 'mejor: ' + soles(it.price) + (it.pack ? ' (' + it.pack + ' ' + it.unit + ')' : '') : '' }}</span>
            <button matIconButton matListItemMeta (click)="remove(it)" aria-label="Quitar"><mat-icon>close</mat-icon></button>
          </mat-list-item>
        }
      </mat-list>
    } @empty {
      <p class="muted">Lista vacía. Agrega cosas o toca «Sugerir» para calcularla según lo que comes.</p>
    }
    @if (total()) { <p class="title-m" style="text-align:right">Total estimado: {{ soles(total()) }}</p> }
  `,
})
export class Shopping implements OnInit {
  private api = inject(ApiService);
  private toast = inject(ToastService);
  readonly products = input<Product[]>([]);
  readonly items = signal<ShopItem[]>(this.api.cached<ShopItem[]>(URL_) || []);
  readonly suggestions = signal<Suggestion[]>([]);
  text = '';
  soles = soles;

  readonly matches = computed(() => this.products().slice(0, 300));
  readonly doneCount = computed(() => this.items().filter(i => i.done).length);
  readonly groups = computed(() => {
    const by = new Map<string, ShopItem[]>();
    for (const i of this.items()) { const k = i.store || 'Sin tienda'; (by.get(k) || by.set(k, []).get(k)!).push(i); }
    return [...by.entries()].sort(([a], [b]) => (a === 'Sin tienda' ? 1 : b === 'Sin tienda' ? -1 : a.localeCompare(b)))
      .map(([store, items]) => ({ store, items, total: items.filter(i => !i.done).reduce((s, i) => s + this.cost(i), 0) }));
  });
  readonly total = computed(() => this.groups().reduce((s, g) => s + g.total, 0));
  /** Costo: precio del envase × cantidad si el texto empieza con un número de envases ("2 × 1000 g" o "2"). */
  private cost(i: ShopItem) {
    if (i.price == null) return 0;
    const n = parseInt(String(i.qty || '1'), 10);
    return i.price * (n > 0 && n < 50 ? n : 1);
  }

  ngOnInit() { this.load(); }
  async load() { const d = await this.api.getCached<ShopItem[]>(URL_).catch(() => null); if (d) this.items.set(d); }
  private async post(body: { name: string; productId?: string | null; qty?: string | null }) {
    try { await this.api.post(URL_, body); await this.load(); } catch (e: any) { this.toast.say(e?.message || 'Sin conexión'); }
  }
  add() {
    const t = this.text.trim(); if (!t) return;
    const p = this.products().find(x => x.name.toLowerCase() === t.toLowerCase());
    this.text = '';
    this.post({ name: p ? p.name : t, productId: p?.id || null });
  }
  addProduct(p: Product) { this.text = ''; this.post({ name: p.name, productId: p.id }); }
  async toggle(it: ShopItem, done: boolean) {
    this.items.update(x => x.map(y => (y.id === it.id ? { ...y, done } : y)));
    this.api.queue('PUT', `${URL_}/${it.id}`, { done });
  }
  remove(it: ShopItem) { this.items.update(x => x.filter(y => y.id !== it.id)); this.api.queue('DELETE', `${URL_}/${it.id}`); }
  async clearDone() { try { await this.api.post(URL_ + '/clear-done'); await this.load(); } catch { this.toast.say('Sin conexión'); } }
  async suggest() {
    try {
      const s = await this.api.get<Suggestion[]>(URL_ + '/suggest?days=7');
      this.suggestions.set(s);
      if (!s.length) this.toast.say('Sin sugerencias: registra comidas «desde un producto» con sus gramos.');
    } catch { this.toast.say('Sin conexión'); }
  }
  async takeSuggestion(s: Suggestion) { this.suggestions.update(x => x.filter(y => y !== s)); await this.post({ name: s.name, productId: s.productId, qty: s.qty }); }
  async takeAll() { const all = this.suggestions(); this.suggestions.set([]); for (const s of all) await this.api.post(URL_, { name: s.name, productId: s.productId, qty: s.qty }).catch(() => {}); this.load(); }
}

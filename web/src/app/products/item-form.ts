import { Component, computed, inject, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatDialog } from '@angular/material/dialog';
import { ApiService } from '../core/api.service';
import { ToastService } from '../core/toast.service';
import { scanBarcode } from '../core/barcode';
import { NUTRI_FIELDS, Product } from './models';
import { localDate, parseNum, soles } from '../core/util';

export type Kind = 'frente' | 'etiqueta' | 'precio' | 'otro';
export interface DraftItem {
  match_id: string | null; name: string; brand: string | null; category: string | null; unit: 'g' | 'ml'; barcode: string | null;
  kcal: number | null; protein: number | null; carbs: number | null; sugar: number | null; fat: number | null; sat_fat: number | null;
  fiber: number | null; sodium: number | null; serving_g: number | null; nutriscore?: string | null;
  price: number | null; qty: number | null; store: string | null; is_offer: boolean; offer_note: string | null;
  valid_until: string | null; date: string | null;
  photos: { file: string; kind: Kind }[];
  insight?: string | null; source?: string | null;
}
export const emptyItem = (): DraftItem => ({
  match_id: null, name: '', brand: null, category: null, unit: 'g', barcode: null,
  kcal: null, protein: null, carbs: null, sugar: null, fat: null, sat_fat: null, fiber: null, sodium: null, serving_g: null,
  price: null, qty: null, store: localStorage.getItem('last_store') || null, is_offer: false, offer_note: null, valid_until: null, date: localDate(), photos: [],
});

/** Formulario de producto + precio usado por el chat y por la transcripción de pendientes. */
@Component({
  selector: 'app-item-form',
  imports: [FormsModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatCheckboxModule, MatAutocompleteModule, MatExpansionModule, MatButtonModule, MatIconModule],
  styles: `
    .insight { display: flex; gap: 8px; align-items: center; padding: 8px 12px; border-radius: 12px; margin-bottom: 12px;
      background: var(--mat-sys-tertiary-container); color: var(--mat-sys-on-tertiary-container); }
    mat-form-field { margin-top: 8px; }
  `,
  template: `
    @let it = item();
    @if (it.insight) { <div class="insight"><mat-icon>insights</mat-icon><span>{{ it.insight }}</span></div> }
    <mat-form-field class="full">
      <mat-label>Producto</mat-label>
      <mat-select [value]="it.match_id" (selectionChange)="setMatch($event.value)">
        <mat-option [value]="null">+ Crear producto nuevo</mat-option>
        @for (p of products(); track p.id) { <mat-option [value]="p.id">{{ p.name }}{{ p.brand ? ' · ' + p.brand : '' }}</mat-option> }
      </mat-select>
    </mat-form-field>
    @if (!it.match_id) {
      <mat-form-field class="full"><mat-label>Nombre</mat-label><input matInput [ngModel]="it.name" (ngModelChange)="upd('name', $event)"></mat-form-field>
      <div class="grid2">
        <mat-form-field><mat-label>Marca</mat-label><input matInput [ngModel]="it.brand" (ngModelChange)="upd('brand', $event)"></mat-form-field>
        <mat-form-field><mat-label>Categoría</mat-label>
          <input matInput [matAutocomplete]="cats" [ngModel]="it.category" (ngModelChange)="upd('category', $event)">
          <mat-autocomplete #cats="matAutocomplete">@for (c of categories(); track c) { <mat-option [value]="c">{{ c }}</mat-option> }</mat-autocomplete>
        </mat-form-field>
      </div>
      <mat-form-field class="full"><mat-label>Se mide en</mat-label>
        <mat-select [value]="it.unit" (selectionChange)="upd('unit', $event.value)">
          <mat-option value="g">gramos (sólido)</mat-option><mat-option value="ml">ml (líquido)</mat-option>
        </mat-select>
      </mat-form-field>
    }
    <mat-form-field class="full"><mat-label>Código de barras</mat-label>
      <input matInput inputmode="numeric" [ngModel]="it.barcode" (ngModelChange)="upd('barcode', $event)" (keydown.enter)="lookup()">
      <button matIconButton matSuffix (click)="scan()" aria-label="Escanear código"><mat-icon>barcode_scanner</mat-icon></button>
    </mat-form-field>

    <div class="grid2">
      <mat-form-field><mat-label>Precio</mat-label><span matTextPrefix>S/&nbsp;</span>
        <input matInput inputmode="decimal" [ngModel]="it.price" (ngModelChange)="num('price', $event)"></mat-form-field>
      <mat-form-field><mat-label>Contenido</mat-label>
        <input matInput inputmode="decimal" [ngModel]="it.qty" (ngModelChange)="num('qty', $event)"><span matTextSuffix>{{ it.unit }}</span>
        @if (perUnit(); as pu) { <mat-hint>{{ pu }}</mat-hint> }
      </mat-form-field>
    </div>
    <div class="grid2">
      <mat-form-field><mat-label>Tienda</mat-label>
        <input matInput [matAutocomplete]="st" [ngModel]="it.store" (ngModelChange)="upd('store', $event)">
        <mat-autocomplete #st="matAutocomplete">@for (s of stores(); track s) { <mat-option [value]="s">{{ s }}</mat-option> }</mat-autocomplete>
      </mat-form-field>
      <mat-form-field><mat-label>Fecha</mat-label><input matInput type="date" [max]="today" [ngModel]="it.date" (ngModelChange)="upd('date', $event)"></mat-form-field>
    </div>
    <mat-checkbox [checked]="it.is_offer" (change)="upd('is_offer', $event.checked)">Es oferta</mat-checkbox>
    @if (it.is_offer) {
      <div class="grid2">
        <mat-form-field><mat-label>Detalle</mat-label><input matInput [ngModel]="it.offer_note" (ngModelChange)="upd('offer_note', $event)" placeholder="2x1, -30%…"></mat-form-field>
        <mat-form-field><mat-label>Válida hasta</mat-label><input matInput type="date" [ngModel]="it.valid_until" (ngModelChange)="upd('valid_until', $event)"></mat-form-field>
      </div>
    }
    <mat-accordion>
      <mat-expansion-panel [expanded]="nutriOpen()">
        <mat-expansion-panel-header>
          <mat-panel-title>Nutrición por 100 {{ it.unit }}</mat-panel-title>
          <mat-panel-description>{{ hasNutri() ? (it.protein != null ? it.protein + ' g prot' : 'con datos') : (it.match_id ? 'ya guardada' : 'de la etiqueta') }}</mat-panel-description>
        </mat-expansion-panel-header>
        @if (it.match_id) { <p class="muted">Déjalo vacío para no cambiar lo que ya tienes guardado.</p> }
        <div class="grid2">
          @for (f of fields; track f.key) {
            <mat-form-field><mat-label>{{ f.label }} ({{ f.unit }})</mat-label>
              <input matInput inputmode="decimal" [ngModel]="$any(it)[f.key]" (ngModelChange)="num($any(f.key), $event)"></mat-form-field>
          }
          <mat-form-field><mat-label>Porción ({{ it.unit }})</mat-label><input matInput inputmode="decimal" [ngModel]="it.serving_g" (ngModelChange)="num('serving_g', $event)"></mat-form-field>
        </div>
      </mat-expansion-panel>
    </mat-accordion>
  `,
})
export class ItemForm {
  private api = inject(ApiService);
  private toast = inject(ToastService);
  private dialog = inject(MatDialog);
  readonly item = model.required<DraftItem>();
  readonly products = input<Product[]>([]);
  readonly stores = input<string[]>([]);
  readonly expandNutri = input(false);
  readonly categories = computed(() => [...new Set(this.products().map(p => p.category).filter(Boolean) as string[])].sort());
  readonly fields = NUTRI_FIELDS;
  readonly today = localDate();
  readonly hasNutri = computed(() => NUTRI_FIELDS.some(f => (this.item() as any)[f.key] != null));
  readonly nutriOpen = computed(() => this.expandNutri() || (this.hasNutri() && !this.item().match_id));
  readonly perUnit = computed(() => { const it = this.item(); return it.price != null && it.qty ? soles((it.price / it.qty) * 1000) + (it.unit === 'ml' ? '/L' : '/kg') : ''; });

  upd(k: keyof DraftItem, v: any) { this.item.update(x => ({ ...x, [k]: v })); }
  num(k: keyof DraftItem, v: string) { this.upd(k, parseNum(v)); }
  setMatch(id: string | null) {
    const p = this.products().find(x => x.id === id);
    this.item.update(x => (p ? { ...x, match_id: p.id, name: p.name, brand: p.brand, category: p.category, unit: p.unit } : { ...x, match_id: null }));
  }
  async scan() {
    const code = await scanBarcode(this.dialog);
    if (code) { this.upd('barcode', code); await this.lookup(); }
  }
  /** Busca el código en tus productos y en Open Food Facts; solo llena lo que está vacío. */
  async lookup() {
    const code = String(this.item().barcode || '').replace(/\D/g, '');
    if (code.length < 8) return;
    try {
      const r = await this.api.get<{ mine: { id: string; name: string } | null; off: Record<string, any> | null }>('/api/barcode/' + code);
      if (r.mine) { this.setMatch(r.mine.id); this.toast.say('Ya lo tienes: ' + r.mine.name); return; }
      if (!r.off) { this.toast.say('No está en Open Food Facts'); return; }
      const it: any = { ...this.item() }; let n = 0;
      for (const k of ['name', 'brand', 'unit', 'qty', 'serving_g', 'nutriscore', ...NUTRI_FIELDS.map(f => f.key as string)]) {
        if (r.off[k] != null && r.off[k] !== '' && (it[k] == null || it[k] === '' || k === 'unit')) { it[k] = r.off[k]; n++; }
      }
      it.source = 'Open Food Facts';
      this.item.set(it);
      this.toast.say(`${n} datos de Open Food Facts`);
    } catch { this.toast.say('Sin conexión'); }
  }
}

import { Component, computed, inject, input, signal, OnInit, TemplateRef, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgTemplateOutlet } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatListModule } from '@angular/material/list';
import { MatIconModule } from '@angular/material/icon';
import { MatChipsModule } from '@angular/material/chips';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatBottomSheet } from '@angular/material/bottom-sheet';
import { MatDialog } from '@angular/material/dialog';
import { scanBarcode } from '../core/barcode';
import { SheetCtl } from '../core/sheet';
import { Router } from '@angular/router';
import { ApiService } from '../core/api.service';
import { ToastService } from '../core/toast.service';
import { LabelCard } from './label-card';
import { Product, NUTRI_FIELDS, perKg, proteinPerSol, proteinPer100kcal, nutriScore } from './models';
import { localDate, parseNum, shrinkImage, soles, shortDate } from '../core/util';

type Kind = 'frente' | 'etiqueta' | 'precio' | 'otro';
interface Pending { blob: Blob; kind: Kind; url: string }
const KIND_LABEL: Record<string, string> = { frente: 'Frente', etiqueta: 'Etiqueta', precio: 'Precio', otro: 'Otro' };
const emptyPrice = () => ({ store: localStorage.getItem('last_store') || '', price: '', qty: '', is_offer: false, offer_note: '', date: localDate(), valid_until: '' });

@Component({ selector: 'app-product-edit', imports: [LabelCard, FormsModule, NgTemplateOutlet, MatButtonModule, MatCardModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatListModule, MatIconModule, MatChipsModule, MatCheckboxModule, MatAutocompleteModule, MatExpansionModule, MatProgressBarModule], templateUrl: './product-edit.html' })
export class ProductEdit implements OnInit {
  private api = inject(ApiService);
  private router = inject(Router);
  private toast = inject(ToastService);
  private sheetCtl = new SheetCtl(inject(MatBottomSheet));
  private dialog = inject(MatDialog);
  private priceTpl = viewChild.required<TemplateRef<unknown>>('priceTpl');

  readonly id = input<string>();               // de la ruta /productos/:id
  readonly product = signal<Product | null>(null);
  readonly form = signal<Record<string, any>>({ unit: 'g' });
  readonly pending = signal<Pending[]>([]);
  readonly stores = signal<string[]>([]);
  readonly categories = signal<string[]>([]);
  readonly saving = signal(false);
  readonly viewer = signal<string | null>(null);
  readonly priceOpen = signal(false);
  readonly price = signal(emptyPrice());
  readonly firstPrice = signal(emptyPrice());   // precio al crear
  private pricePhoto: Blob | null = null;
  readonly pricePhotoUrl = signal<string | null>(null);
  readonly showNutri = signal(false);

  readonly fields = NUTRI_FIELDS;
  readonly kindLabel = KIND_LABEL;
  soles = soles; shortDate = shortDate; perKg = perKg;
  readonly isNew = computed(() => !this.id() || this.id() === 'nuevo');

  readonly metrics = computed(() => {
    const p = this.product(); if (!p) return [];
    const out: { b: string; s: string }[] = [];
    const ppk = proteinPer100kcal(p); if (ppk != null) out.push({ b: ppk.toFixed(1) + ' g', s: 'proteína por 100 kcal' });
    const ps = proteinPerSol(p); if (ps != null) out.push({ b: ps.toFixed(1) + ' g', s: 'proteína por S/ 1 (mejor precio)' });
    const k = perKg(p.best_price); if (k != null) out.push({ b: soles(k), s: `por ${p.unit === 'ml' ? 'litro' : 'kg'} (mejor precio)` });
    const l = perKg(p.last_price); if (l != null && p.last_price !== p.best_price) out.push({ b: soles(l), s: `por ${p.unit === 'ml' ? 'litro' : 'kg'} (último)` });
    return out;
  });

  /** Nutri-Score con los valores del formulario (Open Food Facts o estimado). */
  readonly ns = computed(() => {
    const f = this.form(), n = (k: string) => parseNum(f[k]);
    return nutriScore({ kcal: n('kcal'), sugar: n('sugar'), sat_fat: n('sat_fat'), sodium: n('sodium'), fiber: n('fiber'), protein: n('protein'), unit: f['unit'], nutriscore: f['nutriscore'] || null });
  });
  /** Historial de precio por kg/L (más antiguo → más reciente) y mejor precio por tienda. */
  readonly history = computed(() => {
    const ps = (this.product()?.prices || []).filter(p => p.qty).map(p => ({ date: p.date, v: perKg(p)!, store: p.store || 'Sin tienda', offer: p.is_offer }))
      .sort((a, b) => (a.date < b.date ? -1 : 1));
    if (!ps.length) return null;
    const vs = ps.map(p => p.v), mn = Math.min(...vs), mx = Math.max(...vs), k = mx - mn || 1;
    const t0 = new Date(ps[0].date).getTime(), t1 = new Date(ps[ps.length - 1].date).getTime();
    const pts = ps.map(p => ({ ...p, x: +(8 + ((new Date(p.date).getTime() - t0) / Math.max(1, t1 - t0)) * 284).toFixed(1), y: +(100 - ((p.v - mn) / k) * 88).toFixed(1) }));
    const stores = new Map<string, { store: string; min: number; last: string; n: number }>();
    for (const p of ps) {
      const s = stores.get(p.store);
      if (!s) stores.set(p.store, { store: p.store, min: p.v, last: p.date, n: 1 });
      else { s.min = Math.min(s.min, p.v); s.last = p.date > s.last ? p.date : s.last; s.n++; }
    }
    const avg = vs.reduce((a, b) => a + b, 0) / vs.length;
    return { pts, line: pts.map(p => `${p.x},${p.y}`).join(' '), mn, mx, avg, stores: [...stores.values()].sort((a, b) => a.min - b.min) };
  });

  async ngOnInit() {
    this.api.get<{ name: string }[]>('/api/stores').then(s => this.stores.set(s.map(x => x.name))).catch(() => {});
    const all = this.api.cached<Product[]>('/api/products') || [];
    this.categories.set([...new Set(all.map(p => p.category).filter(Boolean) as string[])].sort());
    if (!this.isNew()) await this.load();
    else this.showNutri.set(true);
  }
  async load() {
    try {
      const p = await this.api.get<Product>('/api/products/' + this.id());
      this.product.set(p);
      const f: Record<string, any> = { name: p.name, brand: p.brand || '', category: p.category || '', unit: p.unit, rating: p.rating || '', notes: p.notes || '', serving_g: p.serving_g ?? '', barcode: p.barcode || '', nutriscore: p.nutriscore || '', alert_price: p.alert_price ?? '' };
      NUTRI_FIELDS.forEach(x => (f[x.key] = p[x.key] ?? ''));
      this.form.set(f);
      this.showNutri.set(NUTRI_FIELDS.some(x => p[x.key] != null));
    } catch (e: any) { this.toast.say(e?.message || 'Sin conexión'); }
  }
  set(k: string, v: any) { this.form.update(f => ({ ...f, [k]: v })); }

  /* ---------- Código de barras ---------- */
  async scan() {
    const code = await scanBarcode(this.dialog);
    if (!code) return;
    this.set('barcode', code);
    await this.lookup(code);
  }
  async lookup(code = String(this.form()['barcode'] || '')) {
    if (code.replace(/\D/g, '').length < 8) { this.toast.say('Código muy corto'); return; }
    try {
      const r = await this.api.get<{ mine: { id: string; name: string } | null; off: Record<string, any> | null }>('/api/barcode/' + code);
      if (r.mine && r.mine.id !== this.id()) {
        if (confirm(`Ya tienes «${r.mine.name}» con este código. ¿Abrirlo?`)) this.router.navigate(['/productos', r.mine.id]);
        return;
      }
      if (!r.off) { this.toast.say('No está en Open Food Facts. Llena los datos de la etiqueta.'); return; }
      const f = { ...this.form() };
      let n = 0;
      for (const k of ['name', 'brand', 'unit', 'serving_g', 'nutriscore', ...NUTRI_FIELDS.map(x => x.key as string)]) {
        const v = r.off[k];
        if (v != null && v !== '' && (f[k] === undefined || f[k] === null || f[k] === '' || (k === 'unit' && this.isNew()))) { f[k] = v; n++; }
      }
      this.form.set(f);
      if (r.off['qty'] && this.isNew() && !this.firstPrice().qty) this.upd('first', 'qty', String(r.off['qty']));
      this.showNutri.set(true);
      this.toast.say(n ? `${n} datos de Open Food Facts` : 'Open Food Facts no tenía datos nuevos');
    } catch (e: any) { this.toast.say(e?.message || 'Sin conexión'); }
  }

  /* ---------- Fotos ---------- */
  async pick(ev: Event, kind: Kind) {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0]; input.value = '';
    if (!file) return;
    const blob = await shrinkImage(file);
    if (this.isNew()) { this.pending.update(p => [...p, { blob, kind, url: URL.createObjectURL(blob) }]); return; }
    try { await this.upload(this.id()!, blob, kind); await this.load(); this.toast.say('Foto guardada'); }
    catch (e: any) { this.toast.say('No se pudo subir: ' + (e?.message || 'sin conexión')); }
  }
  private upload(pid: string, blob: Blob, kind: Kind) {
    const fd = new FormData(); fd.append('kind', kind); fd.append('photo', blob, 'foto.jpg');
    return this.api.post<{ id: string }>(`/api/products/${pid}/photos`, fd);
  }
  removePending(i: number) { this.pending.update(p => p.filter((_, j) => j !== i)); }
  async removePhoto(id: string) {
    if (!confirm('¿Eliminar esta foto?')) return;
    try { await this.api.del('/api/photos/' + id); await this.load(); } catch { this.toast.say('Sin conexión'); }
  }

  /* ---------- Guardar producto ---------- */
  private body() {
    const f = this.form(), b: Record<string, any> = { ...f };
    [...NUTRI_FIELDS.map(x => x.key as string), 'serving_g', 'rating', 'alert_price'].forEach(k => (b[k] = parseNum(f[k])));
    return b;
  }
  async save() {
    if (!String(this.form()['name'] || '').trim()) { this.toast.say('Ponle un nombre'); return; }
    this.saving.set(true);
    try {
      if (this.isNew()) {
        const { id } = await this.api.post<{ id: string }>('/api/products', this.body());
        for (const p of this.pending()) await this.upload(id, p.blob, p.kind);
        const fp = this.firstPrice();
        if (parseNum(fp.price) !== null) await this.postPrice(id, fp, null);
        this.toast.say('Producto guardado');
        await this.router.navigate(['/productos', id], { replaceUrl: true }); // misma pantalla: recarga a mano
        this.pending.set([]); this.firstPrice.set(emptyPrice());
        await this.load();
      } else {
        await this.api.put('/api/products/' + this.id(), this.body());
        this.toast.say('Cambios guardados');
        await this.load();
      }
    } catch (e: any) { this.toast.say('No se pudo guardar: ' + (e?.message || 'sin conexión')); }
    finally { this.saving.set(false); }
  }
  async remove() {
    if (!confirm('¿Eliminar este producto con sus fotos y precios?')) return;
    try { await this.api.del('/api/products/' + this.id()); this.router.navigate(['/productos']); }
    catch { this.toast.say('Sin conexión'); }
  }

  /* ---------- Precios ---------- */
  openPrice() { this.price.set(emptyPrice()); this.pricePhoto = null; this.pricePhotoUrl.set(null); this.priceOpen.set(true); this.sheetCtl.open(this.priceTpl(), () => this.priceOpen.set(false)); }
  async pickPricePhoto(ev: Event) {
    const input = ev.target as HTMLInputElement, file = input.files?.[0]; input.value = '';
    if (!file) return;
    this.pricePhoto = await shrinkImage(file);
    this.pricePhotoUrl.set(URL.createObjectURL(this.pricePhoto));
  }
  private async postPrice(pid: string, p: ReturnType<typeof emptyPrice>, photo: Blob | null) {
    let photo_id: string | null = null;
    if (photo) photo_id = (await this.upload(pid, photo, 'precio')).id;
    if (p.store) localStorage.setItem('last_store', p.store);
    await this.api.post(`/api/products/${pid}/prices`, { ...p, price: parseNum(p.price), qty: parseNum(p.qty), photo_id });
  }
  async savePrice() {
    const p = this.price();
    if (parseNum(p.price) === null) { this.toast.say('Pon el precio'); return; }
    this.saving.set(true);
    try { await this.postPrice(this.id()!, p, this.pricePhoto); this.sheetCtl.close(); await this.load(); this.toast.say('Precio guardado'); }
    catch (e: any) { this.toast.say('No se pudo guardar: ' + (e?.message || 'sin conexión')); }
    finally { this.saving.set(false); }
  }
  async removePrice(id: string) {
    if (!confirm('¿Eliminar este precio?')) return;
    try { await this.api.del('/api/prices/' + id); await this.load(); } catch { this.toast.say('Sin conexión'); }
  }
  upd(w: 'price' | 'first', k: string, v: any) { (w === 'price' ? this.price : this.firstPrice).update(p => ({ ...p, [k]: v })); }
  async removeLabel() {
    if (!confirm('¿Quitar la etiqueta importada? La nutrición se conserva.')) return;
    try { await this.api.del(`/api/products/${this.id()}/label`); await this.load(); } catch { this.toast.say('Sin conexión'); }
  }
  back() { this.router.navigate(['/productos']); }
}

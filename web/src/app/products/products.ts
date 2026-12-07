import { Component, computed, inject, signal, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatListModule } from '@angular/material/list';
import { MatIconModule } from '@angular/material/icon';
import { MatChipsModule } from '@angular/material/chips';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../core/api.service';
import { ToastService } from '../core/toast.service';
import { Product, perKg, proteinPerSol, nutriScore, underTarget } from './models';
import { Shopping } from './shopping';
import { soles, shortDate } from '../core/util';

interface Offer { id: string; product_id: string; product: string; brand: string | null; unit: string; price: number; qty: number | null; offer_note: string | null; date: string; valid_until: string | null; store: string | null; photo: string | null }

@Component({ selector: 'app-products', imports: [Shopping, FormsModule, RouterLink, MatButtonModule, MatButtonToggleModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatListModule, MatIconModule, MatChipsModule, MatCheckboxModule], templateUrl: './products.html' })
export class Products implements OnInit {
  private api = inject(ApiService);
  private router = inject(Router);
  private toast = inject(ToastService);

  readonly tab = signal<'lista' | 'ofertas' | 'compras'>((sessionStorage.getItem('prod_tab') as any) || 'lista');
  readonly products = signal<Product[]>(this.api.cached<Product[]>('/api/products') || []);
  readonly offers = signal<Offer[]>(this.api.cached<Offer[]>('/api/offers') || []);
  readonly search = signal('');
  readonly category = signal('');
  readonly sort = signal<'nombre' | 'proteina' | 'precio' | 'protsol'>('nombre');
  readonly compareMode = signal(false);
  readonly selected = signal<string[]>([]);

  soles = soles; shortDate = shortDate; perKg = perKg; proteinPerSol = proteinPerSol; nutriScore = nutriScore;
  readonly targets = computed(() => this.products().filter(p => underTarget(p, p.last_price)));

  readonly categories = computed(() => [...new Set(this.products().map(p => p.category).filter(Boolean) as string[])].sort());
  readonly filtered = computed(() => {
    const s = this.search().trim().toLowerCase(), c = this.category();
    const list = this.products().filter(p => (!c || p.category === c) && (!s || `${p.name} ${p.brand || ''} ${p.category || ''}`.toLowerCase().includes(s)));
    const key = this.sort();
    const val = (p: Product) => key === 'proteina' ? -(p.protein ?? -1) : key === 'precio' ? (perKg(p.best_price) ?? 1e9) : key === 'protsol' ? -(proteinPerSol(p) ?? -1) : 0;
    return key === 'nombre' ? list : [...list].sort((a, b) => val(a) - val(b));
  });

  async ngOnInit() {
    const [p, o] = await Promise.all([
      this.api.getCached<Product[]>('/api/products').catch(() => null),
      this.api.getCached<Offer[]>('/api/offers').catch(() => null),
    ]);
    if (p) this.products.set(p);
    if (o) this.offers.set(o);
  }
  setTab(t: 'lista' | 'ofertas' | 'compras') { this.tab.set(t); sessionStorage.setItem('prod_tab', t); }

  tap(p: Product) {
    if (!this.compareMode()) { this.router.navigate(['/productos', p.id]); return; }
    const s = this.selected();
    if (s.includes(p.id)) this.selected.set(s.filter(x => x !== p.id));
    else if (s.length >= 4) this.toast.say('Máximo 4 productos');
    else this.selected.set([...s, p.id]);
  }
  toggleCompare() { this.compareMode.update(v => !v); this.selected.set([]); }
  goCompare() {
    if (this.selected().length < 2) { this.toast.say('Elige al menos 2 productos'); return; }
    this.router.navigate(['/comparar'], { queryParams: { ids: this.selected().join(',') } });
  }
  fmt(n: number | null, d = 1) { return n == null ? '—' : String(+n.toFixed(d)); }
}

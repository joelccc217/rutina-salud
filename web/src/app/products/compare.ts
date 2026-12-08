import { Component, computed, inject, input, signal, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatTableModule } from '@angular/material/table';
import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { ApiService } from '../core/api.service';
import { Product, perKg, proteinPerSol, proteinPer100kcal, nutriScore } from './models';
import { soles } from '../core/util';

interface Metric { label: string; get: (p: Product) => number | null; better: 'high' | 'low' | null; fmt: (n: number) => string }
const f1 = (n: number) => String(+n.toFixed(1));

@Component({ selector: 'app-compare', imports: [RouterLink, MatTableModule, MatCardModule, MatButtonModule, MatIconModule], templateUrl: './compare.html' })
export class Compare implements OnInit {
  private api = inject(ApiService);
  readonly ids = input<string>('');
  readonly products = signal<Product[]>([]);

  readonly metrics: Metric[] = [
    { label: 'Proteína (g/100)', get: p => p.protein, better: 'high', fmt: f1 },
    { label: 'Proteína por 100 kcal', get: proteinPer100kcal, better: 'high', fmt: f1 },
    { label: 'Calorías (kcal/100)', get: p => p.kcal, better: null, fmt: n => String(Math.round(n)) },
    { label: 'Carbohidratos (g/100)', get: p => p.carbs, better: null, fmt: f1 },
    { label: 'Azúcares (g/100)', get: p => p.sugar, better: 'low', fmt: f1 },
    { label: 'Grasa (g/100)', get: p => p.fat, better: null, fmt: f1 },
    { label: 'Grasa saturada (g/100)', get: p => p.sat_fat, better: 'low', fmt: f1 },
    { label: 'Fibra (g/100)', get: p => p.fiber, better: 'high', fmt: f1 },
    { label: 'Sodio (mg/100)', get: p => p.sodium, better: 'low', fmt: n => String(Math.round(n)) },
    { label: 'Octógonos de advertencia', get: p => (Array.isArray(p.label?.octogonos_advertencia) ? p.label.octogonos_advertencia.length : null), better: 'low', fmt: n => String(n) },
    { label: 'Nutri-Score (1 = A … 5 = E)', get: p => { const n = nutriScore(p); return n ? 'ABCDE'.indexOf(n.grade) + 1 : null; }, better: 'low', fmt: n => 'ABCDE'[n - 1] },
    { label: 'Precio por kg/L', get: p => perKg(p.best_price), better: 'low', fmt: n => soles(n) },
    { label: 'Proteína por S/ 1', get: p => proteinPerSol(p), better: 'high', fmt: n => f1(n) + ' g' },
  ];

  readonly rows = computed(() => {
    const ps = this.products();
    return this.metrics.map(m => {
      const vals = ps.map(p => m.get(p));
      const known = vals.filter((v): v is number => v != null);
      let best: number | null = null;
      if (m.better && known.length >= 2) best = m.better === 'high' ? Math.max(...known) : Math.min(...known);
      return { label: m.label, cells: vals.map(v => ({ text: v == null ? '—' : m.fmt(v), best: best !== null && v === best && new Set(known).size > 1 })) };
    }).filter(r => r.cells.some(c => c.text !== '—'));
  });
  readonly columns = computed(() => ['metric', ...this.products().map((_, i) => 'p' + i)]);
  readonly wins = computed(() => {
    const w = this.products().map(() => 0);
    this.rows().forEach(r => r.cells.forEach((c, i) => { if (c.best) w[i]++; }));
    return w;
  });
  readonly verdict = computed(() => {
    const w = this.wins(), ps = this.products();
    if (ps.length < 2 || Math.max(...w) === 0) return '';
    const max = Math.max(...w), top = ps.filter((_, i) => w[i] === max);
    return top.length === 1 ? `${top[0].name} gana en ${max} de ${this.rows().filter(r => r.cells.some(c => c.best)).length} criterios.` : 'Empate entre ' + top.map(p => p.name).join(' y ') + '.';
  });

  async ngOnInit() {
    const ids = this.ids().split(',').filter(Boolean);
    const all = (await this.api.getCached<Product[]>('/api/products').catch(() => null)) || [];
    this.products.set(ids.map(id => all.find(p => p.id === id)).filter(Boolean) as Product[]);
  }
}

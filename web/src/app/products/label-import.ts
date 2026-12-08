import { Component, computed, inject, signal, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatIconModule } from '@angular/material/icon';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { ApiService } from '../core/api.service';
import { ToastService } from '../core/toast.service';
import { Product } from './models';

interface Lite { id: string; name: string; brand: string | null }
interface Row {
  index: number; ref: string | null; name: string | null; brand: string | null;
  nutrition: Record<string, number | null> | null; match: Lite | null; how: string; candidates: Lite[];
  choice: string;   // id de producto | 'nuevo' | '' (omitir)
}
const HOW: Record<string, string> = {
  etiqueta: 'Ya importada antes', nombre: 'Mismo nombre', 'nombre y marca': 'Mismo nombre y marca',
  parecido: 'Nombre parecido, revisa', varios: 'Varios posibles, elige', 'sin coincidencia': 'Sin coincidencia',
};

@Component({
  selector: 'app-label-import',
  imports: [FormsModule, RouterLink, MatButtonModule, MatCardModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatIconModule, MatExpansionModule, MatProgressBarModule],
  template: `
  @if (busy()) { <mat-progress-bar mode="indeterminate" class="sticky" /> }
  <div class="page form-page">
    <div class="row"><a matButton routerLink="/productos"><mat-icon>arrow_back</mat-icon>Productos</a></div>
    <h1 class="title-l">Importar etiquetas</h1>

    @if (!rows().length) {
      <mat-card appearance="outlined">
        <mat-card-header><mat-icon mat-card-avatar>upload_file</mat-icon><mat-card-title>Archivo JSON</mat-card-title>
          <mat-card-subtitle>Con la lista «productos»: nombre, nutrición, ingredientes, alérgenos…</mat-card-subtitle></mat-card-header>
        <mat-card-actions>
          <button matButton="filled" (click)="file.click()" [disabled]="busy()"><mat-icon>folder_open</mat-icon>Elegir archivo</button>
          <input #file type="file" accept=".json,application/json" hidden (change)="pick($event)">
        </mat-card-actions>
      </mat-card>
      <mat-accordion>
        <mat-expansion-panel>
          <mat-expansion-panel-header><mat-panel-title>O pegar el JSON</mat-panel-title></mat-expansion-panel-header>
          <mat-form-field class="full"><mat-label>JSON</mat-label><textarea matInput rows="8" [(ngModel)]="text"></textarea></mat-form-field>
          <button matButton="tonal" (click)="read(text)" [disabled]="busy() || !text.trim()">Leer</button>
        </mat-expansion-panel>
      </mat-accordion>
    } @else {
      <p class="muted">Revisa a qué producto va cada etiqueta. La nutrición de la etiqueta reemplaza la que tenías; lo que falte en el JSON se conserva.</p>
      @for (r of rows(); track r.index) {
        <mat-card appearance="outlined">
          <mat-card-header>
            <mat-icon mat-card-avatar>{{ r.choice ? (r.choice === 'nuevo' ? 'add_circle' : 'link') : 'block' }}</mat-icon>
            <mat-card-title>{{ r.name || 'Sin nombre' }}</mat-card-title>
            <mat-card-subtitle>{{ r.brand || '' }}{{ r.brand ? ' · ' : '' }}{{ nutriText(r) }}</mat-card-subtitle>
          </mat-card-header>
          <mat-card-content style="padding-top:12px">
            <mat-form-field class="full">
              <mat-label>Asociar a</mat-label>
              <mat-select [value]="r.choice" (selectionChange)="choose(r, $event.value)">
                <mat-option value="">— No importar —</mat-option>
                <mat-option value="nuevo" [disabled]="!r.name">+ Crear producto nuevo</mat-option>
                @for (p of optionsFor(r); track p.id) { <mat-option [value]="p.id">{{ p.name }}{{ p.brand ? ' · ' + p.brand : '' }}</mat-option> }
              </mat-select>
              <mat-hint [class.warn]="taken(r)">{{ taken(r) ? 'Otra etiqueta ya va a este producto' : how(r) }}</mat-hint>
            </mat-form-field>
          </mat-card-content>
        </mat-card>
      }
      <div class="row">
        <button matButton (click)="reset()">Otro archivo</button>
        <span class="spacer"></span>
        <button matButton="filled" style="height:52px" [disabled]="busy() || !count() || dup()" (click)="save()">Importar {{ count() }}</button>
      </div>
    }
  </div>`,
})
export class LabelImport implements OnInit {
  private api = inject(ApiService);
  private router = inject(Router);
  private toast = inject(ToastService);

  readonly products = signal<Product[]>([]);
  readonly rows = signal<Row[]>([]);
  readonly busy = signal(false);
  text = '';
  private entries: any[] = [];

  readonly count = computed(() => this.rows().filter(r => r.choice).length);
  readonly dup = computed(() => this.rows().some(r => this.taken(r)));

  async ngOnInit() {
    const p = await this.api.getCached<Product[]>('/api/products').catch(() => null);
    if (p) this.products.set(p);
  }

  async pick(ev: Event) {
    const input = ev.target as HTMLInputElement, f = input.files?.[0];
    input.value = '';
    if (f) await this.read(await f.text());
  }

  async read(raw: string) {
    let data: any;
    try { data = JSON.parse(raw); } catch { this.toast.say('El archivo no es un JSON válido'); return; }
    const list = Array.isArray(data) ? data : Array.isArray(data?.productos) ? data.productos : data && typeof data === 'object' ? [data] : [];
    this.entries = list.filter((e: unknown) => e && typeof e === 'object' && !Array.isArray(e));
    if (!this.entries.length) { this.toast.say('No encontré productos en el JSON'); return; }
    this.busy.set(true);
    try {
      const res = await this.api.post<Omit<Row, 'choice'>[]>('/api/labels/preview', { productos: this.entries });
      const used = new Set<string>();
      this.rows.set(res.map(r => {
        const id = r.match && !used.has(r.match.id) ? r.match.id : '';
        if (id) used.add(id);
        return { ...r, choice: id };
      }));
    } catch (e: any) { this.toast.say(e?.message || 'Sin conexión'); }
    finally { this.busy.set(false); }
  }

  optionsFor(r: Row): Lite[] {
    const ids = new Set(r.candidates.map(c => c.id));
    return [...r.candidates, ...this.products().filter(p => !ids.has(p.id)).map(p => ({ id: p.id, name: p.name, brand: p.brand }))];
  }
  choose(r: Row, v: string) { this.rows.update(rs => rs.map(x => (x.index === r.index ? { ...x, choice: v } : x))); }
  taken(r: Row) { return !!r.choice && r.choice !== 'nuevo' && this.rows().some(x => x.index !== r.index && x.choice === r.choice); }
  how(r: Row) {
    if (!r.choice) return 'No se importará';
    if (r.choice === 'nuevo') return 'Se creará un producto con esta etiqueta';
    return r.match?.id === r.choice ? HOW[r.how] || '' : 'Elegido a mano';
  }
  nutriText(r: Row) {
    const n = r.nutrition;
    if (!n) return 'sin tabla nutricional';
    return [n['kcal'] != null ? Math.round(n['kcal']) + ' kcal' : '', n['protein'] != null ? n['protein'] + ' g prot' : ''].filter(Boolean).join(' · ') + ' /100';
  }
  reset() { this.rows.set([]); this.entries = []; }

  async save() {
    const items = this.rows().filter(r => r.choice).map(r => ({ entry: this.entries[r.index], product_id: r.choice }));
    this.busy.set(true);
    try {
      const res = await this.api.post<{ imported: { id: string; name: string }[] }>('/api/labels/import', { items });
      this.toast.say(`${res.imported.length} etiqueta${res.imported.length === 1 ? '' : 's'} importada${res.imported.length === 1 ? '' : 's'}`);
      this.router.navigate(res.imported.length === 1 ? ['/productos', res.imported[0].id] : ['/productos']);
    } catch (e: any) { this.toast.say(e?.message || 'Sin conexión'); }
    finally { this.busy.set(false); }
  }
}

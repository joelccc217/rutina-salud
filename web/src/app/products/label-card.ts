import { Component, computed, input, output } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { MatCardModule } from '@angular/material/card';
import { MatChipsModule } from '@angular/material/chips';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatExpansionModule } from '@angular/material/expansion';

const NAMES: Record<string, string> = {
  energia: 'Energía', proteinas: 'Proteínas', carbohidratos_disponibles: 'Carbohidratos disponibles', carbohidratos: 'Carbohidratos',
  azucares: 'Azúcares', fibra_dietetica: 'Fibra dietética', grasa_total: 'Grasa total', acidos_grasos_saturados: 'Grasas saturadas',
  acidos_grasos_trans: 'Grasas trans', colesterol: 'Colesterol', sodio: 'Sodio', tiamina_vit_b1: 'Tiamina (B1)',
  riboflavina_vit_b2: 'Riboflavina (B2)', niacina: 'Niacina (B3)', vitamina_b6: 'Vitamina B6', acido_folico: 'Ácido fólico',
  vitamina_b12: 'Vitamina B12', hierro: 'Hierro', calcio: 'Calcio', zinc: 'Zinc', vitamina_c: 'Vitamina C', vitamina_a: 'Vitamina A', vitamina_d: 'Vitamina D',
};
const nice = (k: string) => NAMES[k] || (k.charAt(0).toUpperCase() + k.slice(1)).replace(/_/g, ' ');
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const strs = (v: unknown) => (Array.isArray(v) ? v.filter(x => typeof x === 'string' && x.trim()) : []) as string[];
const qty = (v: any) => (isObj(v) && v['valor'] != null ? `${v['valor']} ${v['unidad'] || ''}`.trim() : '—');
// JSONB no conserva el orden de las claves: se ordenan como en una etiqueta.
const ORDER = Object.keys(NAMES), pos = (k: string) => (ORDER.indexOf(k) + 1 || 999);
const rows = (o: unknown) => (isObj(o) ? Object.entries(o).filter(([, v]) => isObj(v)).sort(([a], [b]) => pos(a) - pos(b)).map(([k, v]) => ({
  name: nice(k), p100: qty(v['por_100g'] ?? v['por_100ml']), portion: qty(v['por_porcion']), vrn: v['porcentaje_vrn'] != null ? v['porcentaje_vrn'] + ' %' : '—',
})) : []);

/** Muestra la etiqueta importada (JSON) de un producto. Tolera campos faltantes. */
@Component({
  selector: 'app-label-card',
  imports: [NgTemplateOutlet, MatCardModule, MatChipsModule, MatIconModule, MatButtonModule, MatExpansionModule],
  template: `
  @if (v(); as l) {
    <mat-card appearance="outlined">
      <mat-card-header><mat-icon mat-card-avatar>fact_check</mat-icon><mat-card-title>Etiqueta</mat-card-title>
        <mat-card-subtitle>{{ l.desc || 'Importada desde JSON' }}</mat-card-subtitle></mat-card-header>
      <mat-card-content style="display:flex;flex-direction:column;gap:12px;padding-top:12px">
        @if (l.octo.length) {
          <div class="row" style="flex-wrap:wrap;gap:6px">@for (o of l.octo; track o) { <mat-chip disableRipple class="octo"><mat-icon matChipAvatar>warning</mat-icon>{{ o }}</mat-chip> }</div>
        } @else if (l.hasOcto) { <span class="muted">Sin octógonos de advertencia</span> }
        @if (l.claims.length) {
          <mat-chip-set aria-label="Claims">@for (c of l.claims; track c) { <mat-chip disableRipple>{{ c }}</mat-chip> }</mat-chip-set>
        }
        @if (l.facts.length) {
          <dl class="facts">@for (f of l.facts; track f[0]) { <dt class="muted">{{ f[0] }}</dt><dd>{{ f[1] }}</dd> }</dl>
        }
        @if (l.allergens.length || l.traces.length) {
          <div>
            @if (l.allergens.length) { <div><b>Contiene:</b> {{ l.allergens.join(', ') }}</div> }
            @if (l.traces.length) { <div class="muted">Puede contener: {{ l.traces.join(', ') }}</div> }
          </div>
        }
      </mat-card-content>
      <mat-accordion displayMode="flat">
        @if (l.nutri.length) {
          <mat-expansion-panel>
            <mat-expansion-panel-header><mat-panel-title>Tabla nutricional</mat-panel-title></mat-expansion-panel-header>
            <ng-container *ngTemplateOutlet="tbl; context: { $implicit: l.nutri }" />
          </mat-expansion-panel>
        } @else if (l.note) {
          <p class="muted" style="padding:0 16px">{{ l.note }}</p>
        }
        @if (l.vits.length) {
          <mat-expansion-panel>
            <mat-expansion-panel-header><mat-panel-title>Vitaminas y minerales</mat-panel-title></mat-expansion-panel-header>
            <ng-container *ngTemplateOutlet="tbl; context: { $implicit: l.vits }" />
          </mat-expansion-panel>
        }
        @if (l.ingredients.length) {
          <mat-expansion-panel>
            <mat-expansion-panel-header><mat-panel-title>Ingredientes</mat-panel-title>
              <mat-panel-description>{{ l.ingredients.length }}</mat-panel-description></mat-expansion-panel-header>
            <p style="margin:0">{{ l.ingredients.join(', ') }}.</p>
          </mat-expansion-panel>
        }
        @if (l.maker.length) {
          <mat-expansion-panel>
            <mat-expansion-panel-header><mat-panel-title>Fabricante</mat-panel-title></mat-expansion-panel-header>
            <dl class="facts">@for (f of l.maker; track f[0]) { <dt class="muted">{{ f[0] }}</dt><dd>{{ f[1] }}</dd> }</dl>
          </mat-expansion-panel>
        }
      </mat-accordion>
      <mat-card-actions><button matButton (click)="remove.emit()"><mat-icon>link_off</mat-icon>Quitar etiqueta</button></mat-card-actions>
    </mat-card>
  }
  <ng-template #tbl let-rows>
    <table class="label-table">
      <thead><tr><th></th><th>100 g</th><th>{{ portion() }}</th><th>% VRN</th></tr></thead>
      <tbody>@for (r of rows; track r.name) { <tr><td>{{ r.name }}</td><td class="num">{{ r.p100 }}</td><td class="num">{{ r.portion }}</td><td class="num">{{ r.vrn }}</td></tr> }</tbody>
    </table>
  </ng-template>
  `,
  styles: `
    .facts { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; margin: 0; }
    .facts dd { margin: 0; }
    .octo { --mat-chip-elevated-container-color: #111; --mat-chip-label-text-color: #fff; --mat-chip-with-avatar-avatar-color: #fff; }
    .label-table { width: 100%; border-collapse: collapse; }
    .label-table th, .label-table td { white-space: nowrap; padding: 4px 6px; border-bottom: 1px solid var(--mat-sys-outline-variant); text-align: right; }
    .label-table th:first-child, .label-table td:first-child { text-align: left; white-space: normal; }
  `,
})
export class LabelCard {
  readonly label = input<any>(null);
  readonly remove = output<void>();
  readonly portion = computed(() => {
    const tp = this.label()?.informacion_nutricional?.tamano_porcion;
    return tp?.peso != null ? `Porción ${tp.peso} ${tp.unidad || 'g'}` : 'Porción';
  });

  readonly v = computed(() => {
    const e = this.label();
    if (!isObj(e)) return null;
    const id = isObj(e['identificacion']) ? e['identificacion'] : {};
    const pres = isObj(id['presentacion']) ? id['presentacion'] : {};
    const tr = isObj(id['trazabilidad']) ? id['trazabilidad'] : {};
    const fab = isObj(id['fabricante']) ? id['fabricante'] : {};
    const inf = isObj(e['informacion_nutricional']) ? e['informacion_nutricional'] : {};
    const tp = isObj(inf['tamano_porcion']) ? inf['tamano_porcion'] : null;
    const al = isObj(e['alergenos']) ? e['alergenos'] : {};
    const date = (d: unknown) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + 'T00:00:00').toLocaleDateString('es-PE', { day: 'numeric', month: 'short', year: 'numeric' }) : d);
    const net = pres['peso_neto'] != null ? `${pres['peso_neto']} ${pres['unidad_peso'] || ''}`.trim() : pres['contenido_neto'] ?? pres['contenido_neto_parcial'];
    const facts = ([
      ['Marca', id['marca']], ['Contenido', net], ['Envase', pres['tipo_empaque']],
      ['Porción', tp ? [tp['medida_casera'], tp['peso'] != null ? `${tp['peso']} ${tp['unidad'] || 'g'}` : null].filter(Boolean).join(' · ') : null],
      ['Porciones', inf['porciones_por_envase']], ['Vence', date(tr['fecha_vencimiento'])], ['Producción', date(tr['fecha_produccion'])],
      ['Lote', tr['lote']], ['Conservación', e['conservacion']], ['Modo de uso', e['modo_de_uso']],
    ] as [string, unknown][]).filter(([, x]) => x != null && x !== '').map(([k, x]) => [k, String(x)]);
    const maker = Object.entries(fab).filter(([, x]) => x != null && x !== '')
      .map(([k, x]) => [nice(k.replace(/_parcial$/, '')), Array.isArray(x) ? x.join(', ') : String(x)]);
    return {
      desc: typeof id['descripcion'] === 'string' ? id['descripcion'] : '',
      octo: strs(e['octogonos_advertencia']), hasOcto: Array.isArray(e['octogonos_advertencia']),
      claims: strs(e['etiquetado_frontal_y_claims']),
      facts, maker,
      allergens: strs(al['contiene']), traces: strs(al['trazas_posibles']),
      nutri: rows(inf['valores']), vits: rows(inf['vitaminas_y_minerales']),
      note: typeof inf['nota'] === 'string' ? inf['nota'] : '',
      ingredients: strs(e['ingredientes']),
    };
  });
}

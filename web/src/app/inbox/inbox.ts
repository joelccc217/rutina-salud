import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { ApiService } from '../core/api.service';
import { ToastService } from '../core/toast.service';
import { Kind } from '../products/item-form';
import { localDate, parseNum, shrinkImage, shortDate, soles } from '../core/util';

export interface Capture {
  id: string; photos: { file: string; kind: Kind }[]; store: string | null; price: number | null; qty: number | null;
  is_offer: boolean; offer_note: string | null; date: string; valid_until: string | null; note: string | null; created_at: string;
}
export const KINDS: [Kind, string][] = [['frente', 'Frente'], ['etiqueta', 'Etiqueta'], ['precio', 'Precio'], ['otro', 'Otro']];
const ORDER: Kind[] = ['frente', 'etiqueta', 'precio', 'otro'];
const empty = () => ({ store: localStorage.getItem('last_store') || '', price: '', is_offer: false, offer_note: '', note: '', date: localDate() });

/** Pendientes: fotos tomadas en la tienda, guardadas al instante, para transcribir después. */
@Component({
  selector: 'app-inbox',
  imports: [FormsModule, RouterLink, MatButtonModule, MatCardModule, MatIconModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatCheckboxModule, MatAutocompleteModule, MatProgressBarModule],
  styles: `
    .shots { display: flex; gap: 8px; overflow-x: auto; padding: 4px 0; }
    .shot { display: flex; flex-direction: column; gap: 4px; width: 104px; flex-shrink: 0; }
    .shot img { width: 104px; height: 104px; object-fit: cover; border-radius: 10px; }
    .strip { display: flex; gap: 6px; overflow-x: auto; }
    .strip img { width: 72px; height: 72px; object-fit: cover; border-radius: 8px; flex-shrink: 0; }
    .big { height: 64px; flex: 1; }
  `,
  template: `
    @if (busy()) { <mat-progress-bar mode="indeterminate" class="sticky" /> }
    <div class="page">
      <div class="row">
        <button matButton="filled" class="big" (click)="cam.click()"><mat-icon>photo_camera</mat-icon>Tomar foto</button>
        <button matButton="tonal" class="big" (click)="gal.click()"><mat-icon>photo_library</mat-icon>Galería</button>
        <input #cam type="file" accept="image/*" capture="environment" hidden (change)="pick($event)">
        <input #gal type="file" accept="image/*" multiple hidden (change)="pick($event)">
      </div>

      @if (shots().length || uploading()) {
        <mat-card appearance="outlined">
          <mat-card-header><mat-icon mat-card-avatar>add_photo_alternate</mat-icon><mat-card-title>Nuevo pendiente</mat-card-title>
            <mat-card-subtitle>Todo es opcional menos la foto</mat-card-subtitle></mat-card-header>
          <mat-card-content style="padding-top:8px">
            <div class="shots">
              @for (s of shots(); track s.file; let i = $index) {
                <div class="shot">
                  <img [src]="s.url" alt="">
                  <mat-select [value]="s.kind" (selectionChange)="setKind(i, $event.value)" aria-label="Tipo de foto">
                    @for (k of kinds; track k[0]) { <mat-option [value]="k[0]">{{ k[1] }}</mat-option> }
                  </mat-select>
                  <button matButton (click)="dropShot(i)">Quitar</button>
                </div>
              }
              @if (uploading()) { <span class="muted">Subiendo…</span> }
            </div>
            <div class="row" style="margin-top:4px"><button matButton (click)="cam.click()"><mat-icon>add_a_photo</mat-icon>Otra foto</button></div>
            <div class="grid2" style="margin-top:8px">
              <mat-form-field><mat-label>Tienda</mat-label>
                <input matInput [matAutocomplete]="st" [(ngModel)]="form.store">
                <mat-autocomplete #st="matAutocomplete">@for (s of stores(); track s) { <mat-option [value]="s">{{ s }}</mat-option> }</mat-autocomplete>
              </mat-form-field>
              <mat-form-field><mat-label>Precio</mat-label><span matTextPrefix>S/&nbsp;</span><input matInput inputmode="decimal" [(ngModel)]="form.price"></mat-form-field>
            </div>
            <div class="grid2" style="margin-top:8px;align-items:center">
              <mat-form-field><mat-label>Fecha</mat-label><input matInput type="date" [max]="today" [(ngModel)]="form.date"></mat-form-field>
              <mat-checkbox [(ngModel)]="form.is_offer">Es oferta</mat-checkbox>
            </div>
            @if (form.is_offer) {
              <mat-form-field class="full" style="margin-top:8px"><mat-label>Detalle de la oferta</mat-label><input matInput [(ngModel)]="form.offer_note" placeholder="2x1, -30%, hasta el domingo…"></mat-form-field>
            }
            <mat-form-field class="full" style="margin-top:8px"><mat-label>Nota</mat-label><input matInput [(ngModel)]="form.note" placeholder="Lo que quieras recordar"></mat-form-field>
          </mat-card-content>
          <mat-card-actions>
            <button matButton (click)="discard()">Descartar</button>
            <span class="spacer"></span>
            <button matButton="filled" (click)="save()" [disabled]="!shots().length || uploading() > 0 || busy()"><mat-icon>inbox</mat-icon>Guardar pendiente</button>
          </mat-card-actions>
        </mat-card>
      }

      <div class="row">
        <h2 class="title-m grow">Pendientes ({{ items().length }})</h2>
        <a matButton routerLink="/registrar/chat"><mat-icon>chat</mat-icon>Escribir</a>
      </div>
      @for (c of items(); track c.id) {
        <mat-card appearance="outlined">
          <mat-card-content style="padding-top:12px">
            <div class="strip">@for (p of c.photos; track p.file) { <img [src]="'/uploads/inbox/' + p.file" alt="" loading="lazy"> }</div>
            <p style="margin:8px 0 0">
              {{ c.store || 'Sin tienda' }}{{ c.price != null ? ' · ' + soles(c.price) : '' }}{{ c.is_offer ? ' · ' + (c.offer_note || 'Oferta') : '' }}
              <span class="muted"> · {{ shortDate(c.date) }}</span>
            </p>
            @if (c.note) { <p class="muted" style="margin:4px 0 0">{{ c.note }}</p> }
          </mat-card-content>
          <mat-card-actions>
            <button matButton (click)="remove(c)"><mat-icon>delete</mat-icon>Eliminar</button>
            <span class="spacer"></span>
            <button matButton="tonal" (click)="open(c)"><mat-icon>edit_note</mat-icon>Transcribir</button>
          </mat-card-actions>
        </mat-card>
      } @empty {
        <p class="muted">Sin pendientes. En la tienda toma fotos del frente, la etiqueta y el precio; aquí las transcribes con calma.</p>
      }
    </div>
  `,
})
export class Inbox implements OnInit {
  private api = inject(ApiService);
  private toast = inject(ToastService);
  private router = inject(Router);
  readonly items = signal<Capture[]>(this.api.cached<Capture[]>('/api/captures') || []);
  readonly shots = signal<{ file: string; kind: Kind; url: string }[]>([]);
  readonly uploading = signal(0);
  readonly busy = signal(false);
  readonly stores = signal<string[]>([]);
  readonly kinds = KINDS;
  readonly today = localDate();
  form = empty();
  soles = soles; shortDate = shortDate;

  ngOnInit() {
    this.load();
    this.api.get<{ name: string }[]>('/api/stores').then(s => this.stores.set(s.map(x => x.name))).catch(() => {});
  }
  async load() { const d = await this.api.getCached<Capture[]>('/api/captures').catch(() => null); if (d) this.items.set(d); }

  async pick(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const list = [...(input.files || [])].slice(0, 8); input.value = '';
    for (const f of list) {
      this.uploading.update(n => n + 1);
      try {
        const blob = await shrinkImage(f, 2000, 0.88);   // más resolución: hay que poder leer la etiqueta
        const fd = new FormData(); fd.append('photo', blob, 'foto.jpg');
        const r = await this.api.post<{ file: string }>('/api/captures/photo', fd);
        const kind = ORDER[Math.min(this.shots().length, 3)];
        this.shots.update(s => [...s, { file: r.file, kind, url: URL.createObjectURL(blob) }]);
      } catch (e: any) { this.toast.say('No se pudo subir: ' + (e?.message || 'sin conexión')); }
      finally { this.uploading.update(n => n - 1); }
    }
  }
  setKind(i: number, kind: Kind) { this.shots.update(s => s.map((x, j) => (j === i ? { ...x, kind } : x))); }
  dropShot(i: number) { this.shots.update(s => s.filter((_, j) => j !== i)); }
  discard() { this.shots.set([]); this.form = empty(); }
  async save() {
    this.busy.set(true);
    try {
      const f = this.form;
      await this.api.post('/api/captures', { ...f, price: parseNum(f.price), photos: this.shots().map(s => ({ file: s.file, kind: s.kind })) });
      if (f.store) localStorage.setItem('last_store', f.store);
      this.shots.set([]); this.form = empty();
      this.toast.say('Guardado en pendientes');
      await this.load();
    } catch (e: any) { this.toast.say('No se pudo guardar: ' + (e?.message || 'sin conexión')); }
    finally { this.busy.set(false); }
  }
  async remove(c: Capture) {
    if (!confirm('¿Eliminar este pendiente y sus fotos?')) return;
    try { await this.api.del('/api/captures/' + c.id); await this.load(); } catch { this.toast.say('Sin conexión'); }
  }
  open(c: Capture) { this.router.navigate(['/registrar', c.id]); }
}

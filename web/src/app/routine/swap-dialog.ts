import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatChipsModule } from '@angular/material/chips';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatListModule } from '@angular/material/list';
import { ToastService } from '../core/toast.service';
import { EXERCISES, Exercise, equipKind, exerciseForRoutine, imgUrl } from '../exercises/exercise.data';
import { openExercise } from '../exercises/open-exercise';
import { findItem, Item } from './routine.data';
import { SwapsService, Suggestion, slotOf, suggestionsFor, swaps } from './swaps';

const KINDS = ['Todos', 'Máquina', 'Polea', 'Mancuernas', 'Barra', 'Peso corporal'];
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Cambia un ejercicio de la rutina por un equivalente de la biblioteca (o restaura el original). */
@Component({
  selector: 'app-swap-dialog',
  imports: [FormsModule, MatDialogModule, MatButtonModule, MatIconModule, MatChipsModule, MatFormFieldModule, MatInputModule, MatListModule],
  styles: `
    img.thumb { width: 56px; height: 40px; object-fit: cover; border-radius: 8px; }
    .kind { font-size: .75rem; padding: 0 6px; border-radius: 6px; background: var(--mat-sys-secondary-container); color: var(--mat-sys-on-secondary-container); }
    .kind.eq { background: var(--mat-sys-tertiary-container); color: var(--mat-sys-on-tertiary-container); }
    .fields { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 8px; }
  `,
  template: `
    <h2 mat-dialog-title>Cambiar ejercicio</h2>
    <mat-dialog-content>
      <p class="muted" style="margin-top:0">{{ orig.num }}. {{ orig.name }}@if (current.slot) { · ahora: <b>{{ current.name }}</b> }</p>
      @if (current.slot) {
        <button matButton="tonal" (click)="restore()"><mat-icon>undo</mat-icon>Volver al original</button>
      }

      <mat-form-field class="full" subscriptSizing="dynamic" style="margin-top:12px">
        <mat-label>Buscar en la biblioteca</mat-label>
        <mat-icon matPrefix>search</mat-icon>
        <input matInput [ngModel]="query()" (ngModelChange)="query.set($event)" placeholder="Máquina, press, polea…">
      </mat-form-field>
      <mat-chip-listbox aria-label="Equipo" [value]="kind()" (change)="kind.set($event.value || 'Todos')" style="margin-top:8px">
        @for (k of kinds; track k) { <mat-chip-option [value]="k">{{ k }}</mat-chip-option> }
      </mat-chip-listbox>

      <h3 class="title-m">{{ query() ? 'Resultados' : 'Recomendados para L5-S1' }}</h3>
      @if (!list().length) {
        <p class="muted">{{ query() ? 'Nada en la biblioteca con ese nombre.' : 'No hay equivalentes con ese equipo. Prueba otro filtro o busca.' }}</p>
      }
      <mat-action-list>
        @for (s of list(); track s.ex.id) {
          <button mat-list-item (click)="pick(s.ex)" [activated]="sel()?.id === s.ex.id">
            <img matListItemAvatar class="thumb" [src]="img(s.ex)" alt="" loading="lazy">
            <span matListItemTitle>{{ s.ex.name }}</span>
            <span matListItemLine>
              @if (s.kind === 'equivalente') { <span class="kind eq">Equivalente</span> }
              @else if (s.kind === 'similar') { <span class="kind">Similar</span> }
              @else if (s.kind === 'original') { <span class="kind">Original</span> }
              {{ s.ex.equip }}
            </span>
            @if (sel()?.id === s.ex.id) { <mat-icon matListItemMeta>check_circle</mat-icon> }
          </button>
        }
      </mat-action-list>

      @if (sel(); as ex) {
        <h3 class="title-m">Con {{ ex.name }}</h3>
        <div class="fields">
          <mat-form-field subscriptSizing="dynamic">
            <mat-label>Series × reps</mat-label>
            <input matInput [(ngModel)]="sets" placeholder="4 × 8-10">
          </mat-form-field>
          <mat-form-field subscriptSizing="dynamic">
            <mat-label>Descanso (s)</mat-label>
            <input matInput inputmode="numeric" [(ngModel)]="rest">
          </mat-form-field>
        </div>
        <p class="muted">{{ ex.safety }}</p>
        <p class="muted">Tus cargas se guardan por ejercicio: si vuelves al anterior, retomas donde lo dejaste.</p>
      }
    </mat-dialog-content>
    <mat-dialog-actions>
      @if (sel(); as ex) { <button matButton (click)="tech(ex)"><mat-icon>photo_library</mat-icon>Técnica</button> }
      <span class="spacer"></span>
      <button matButton mat-dialog-close>Cancelar</button>
      <button matButton="filled" [disabled]="!sel()" (click)="apply()">Cambiar</button>
    </mat-dialog-actions>
  `,
})
export class SwapDialog {
  private data = inject<{ item: Item }>(MAT_DIALOG_DATA);
  private ref = inject(MatDialogRef<SwapDialog>);
  private dialog = inject(MatDialog);
  private svc = inject(SwapsService);
  private toast = inject(ToastService);

  readonly slot = slotOf(this.data.item.id);
  readonly orig = findItem(this.slot)!.item;
  readonly current = this.data.item;
  private readonly base = exerciseForRoutine(this.slot);
  private readonly currentEx = exerciseForRoutine(this.current.id);

  readonly kinds = KINDS;
  readonly kind = signal('Todos');
  readonly query = signal('');
  readonly sel = signal<Exercise | null>(null);
  sets = this.current.sets;
  rest = String(this.current.rest);

  readonly list = computed<(Omit<Suggestion, 'kind'> & { kind: Suggestion['kind'] | 'original' | '' })[]>(() => {
    swaps();
    const k = this.kind(), q = norm(this.query().trim());
    let out: (Omit<Suggestion, 'kind'> & { kind: Suggestion['kind'] | 'original' | '' })[];
    if (q) {
      const rec = new Map(suggestionsFor(this.slot).map(s => [s.ex.id, s.kind]));
      out = EXERCISES.filter(e => e.id !== this.currentEx?.id && norm(`${e.name} ${e.equip} ${e.group}`).includes(q))
        .map(ex => ({ ex, kind: ex.id === this.base?.id ? 'original' : rec.get(ex.id) || '' }));
    } else {
      out = suggestionsFor(this.slot);
      if (this.current.slot && this.base) out = [{ ex: this.base, kind: 'original' }, ...out];
    }
    return k === 'Todos' ? out : out.filter(s => equipKind(s.ex) === k);
  });

  img(e: Exercise) { return imgUrl(e, 0); }
  tech(e: Exercise) { openExercise(this.dialog, e); }
  pick(e: Exercise) {
    this.sel.set(e);
    if (e.id === this.base?.id) { this.sets = this.orig.sets; this.rest = String(this.orig.rest); }
  }
  restore() {
    this.svc.restore(this.slot);
    this.toast.say(`Volviste a ${this.orig.name}`);
    this.ref.close(true);
  }
  apply() {
    const ex = this.sel(); if (!ex) return;
    if (ex.id === this.base?.id) return this.restore();
    const sets = this.sets.trim().replace(/\s*[xX*]\s*/, ' × ');
    if (!/^\d+\s*×\s*\S/.test(sets)) { this.toast.say('Series × reps: escribe algo como 4 × 8-10'); return; }
    const r = parseInt(this.rest, 10);
    const rest = Number.isFinite(r) && r >= 0 ? Math.min(r, 600) : this.orig.rest;
    this.svc.set(this.slot, ex.id, sets === this.orig.sets ? null : sets, rest === this.orig.rest ? null : rest);
    this.toast.say(`${this.orig.name} → ${ex.name}`);
    this.ref.close(true);
  }
}

export const openSwap = (dialog: MatDialog, item: Item) =>
  dialog.open(SwapDialog, { data: { item }, width: '100vw', maxWidth: '560px', maxHeight: '92vh', autoFocus: false });

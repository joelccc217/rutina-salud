import { slotsUsing } from '../routine/swaps';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MatCardModule } from '@angular/material/card';
import { MatChipsModule } from '@angular/material/chips';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { AVOID, EXERCISES, Exercise, GROUPS, Group, imgUrl } from './exercise.data';
import { ExerciseNotesService } from './exercise-notes.service';
import { openExercise } from './open-exercise';

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

@Component({
  selector: 'app-exercises',
  imports: [FormsModule, MatCardModule, MatChipsModule, MatFormFieldModule, MatInputModule, MatIconModule, MatListModule, MatSlideToggleModule],
  template: `
    <div class="page">
      <mat-form-field class="full" subscriptSizing="dynamic">
        <mat-icon matPrefix>search</mat-icon>
        <mat-label>Buscar ejercicio</mat-label>
        <input matInput [ngModel]="q()" (ngModelChange)="q.set($event)">
      </mat-form-field>
      <mat-chip-listbox aria-label="Grupo muscular" [value]="group()" (change)="group.set($event.value || null)">
        @for (g of groups; track g) { <mat-chip-option [value]="g">{{ g }}</mat-chip-option> }
      </mat-chip-listbox>
      <mat-slide-toggle [ngModel]="onlyRoutine()" (ngModelChange)="onlyRoutine.set($event)">Solo los de mi rutina</mat-slide-toggle>

      <mat-card appearance="outlined">
        <mat-nav-list>
          @for (e of list(); track e.id) {
            <a mat-list-item (click)="open(e)">
              <img matListItemAvatar class="ex-thumb" [src]="thumb(e)" alt="" loading="lazy">
              <span matListItemTitle>{{ e.name }}</span>
              <span matListItemLine>{{ e.group }} · {{ e.equip }}</span>
              @if (inRoutine(e) || hasVideo(e)) {
                <span matListItemMeta class="row">
                  @if (hasVideo(e)) { <mat-icon aria-label="Tiene video">smart_display</mat-icon> }
                  @if (inRoutine(e)) { <mat-icon class="good" aria-label="En tu rutina">event_available</mat-icon> }
                </span>
              }
            </a>
          } @empty {
            <mat-list-item><span matListItemTitle class="muted">Sin resultados</span></mat-list-item>
          }
        </mat-nav-list>
      </mat-card>

      <mat-card appearance="outlined">
        <mat-card-header>
          <mat-icon mat-card-avatar class="warn">block</mat-icon>
          <mat-card-title>Evitar con L5-S1</mat-card-title>
          <mat-card-subtitle>Por eso no están en la biblioteca</mat-card-subtitle>
        </mat-card-header>
        <mat-card-content>
          <mat-list>
            @for (a of avoid; track a.name) {
              <mat-list-item><span matListItemTitle>{{ a.name }}</span><span matListItemLine>{{ a.why }}</span></mat-list-item>
            }
          </mat-list>
        </mat-card-content>
      </mat-card>
      <p class="muted">Fotos e ids de ejercicios: free-exercise-db (github.com/yuhonas/free-exercise-db), dominio público (Unlicense). Ante dolor que baja a la pierna, hormigueo o pérdida de fuerza, consulta a tu médico o fisioterapeuta.</p>
    </div>
  `,
})
export class Exercises implements OnInit {
  private dialog = inject(MatDialog);
  private notes = inject(ExerciseNotesService);
  readonly groups = GROUPS;
  readonly avoid = AVOID;
  readonly q = signal('');
  readonly group = signal<Group | null>(null);
  readonly onlyRoutine = signal(false);
  readonly list = computed(() => {
    const q = norm(this.q().trim()), g = this.group(), r = this.onlyRoutine();
    return EXERCISES.filter(e => (!g || e.group === g) && (!r || this.inRoutine(e)) && (!q || norm(`${e.name} ${e.equip} ${e.group}`).includes(q)));
  });

  ngOnInit() { this.notes.load(); }
  thumb(e: Exercise) { return imgUrl(e, 0); }
  inRoutine(e: Exercise) { return slotsUsing(e).length > 0; }
  hasVideo(e: Exercise) { return !!this.notes.notes()[e.id]?.videoUrl; }
  open(e: Exercise) { openExercise(this.dialog, e); }
}

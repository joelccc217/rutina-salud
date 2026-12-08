import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer } from '@angular/platform-browser';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatChipsModule } from '@angular/material/chips';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatListModule } from '@angular/material/list';
import { ToastService } from '../core/toast.service';
import { routineData, baseItemsOfDay } from '../routine/routine.data';
import { slotsUsing } from '../routine/swaps';
import { Exercise, imgUrl, youtubeId, youtubeSearch } from './exercise.data';
import { ExerciseNotesService } from './exercise-notes.service';

/** Ficha de un ejercicio: fotos, pasos, cuidado lumbar y video. Se abre con MatDialog. */
@Component({
  selector: 'app-exercise-detail',
  imports: [FormsModule, MatDialogModule, MatButtonModule, MatIconModule, MatChipsModule, MatFormFieldModule, MatInputModule, MatListModule],
  template: `
    <h2 mat-dialog-title>{{ ex.name }}</h2>
    <mat-dialog-content>
      <div class="ex-photos">
        <figure><img [src]="img(0)" [alt]="ex.name + ', posición inicial'" loading="lazy"><figcaption class="muted">Inicio</figcaption></figure>
        <figure><img [src]="img(1)" [alt]="ex.name + ', posición final'" loading="lazy"><figcaption class="muted">Final</figcaption></figure>
      </div>
      <mat-chip-set aria-label="Datos">
        <mat-chip>{{ ex.group }}</mat-chip>
        <mat-chip>{{ ex.equip }}</mat-chip>
        @for (d of inRoutine; track d) { <mat-chip highlighted>{{ d }}</mat-chip> }
      </mat-chip-set>

      <h3 class="title-m">Cómo hacerlo</h3>
      <ol class="ex-steps">@for (s of ex.steps; track $index) { <li>{{ s }}</li> }</ol>

      <h3 class="title-m row"><mat-icon>health_and_safety</mat-icon>Cuidado L5-S1</h3>
      <p>{{ ex.safety }}</p>

      <h3 class="title-m row"><mat-icon>smart_display</mat-icon>Video</h3>
      @if (videoSrc(); as src) {
        <div class="ex-video"><iframe [src]="src" title="Video del ejercicio" allow="encrypted-media; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>
      } @else {
        <p class="muted">Busca un video en YouTube, copia su enlace y pégalo aquí para verlo siempre en esta ficha.</p>
      }
      <div class="row wrap">
        <a matButton="tonal" [href]="search" target="_blank" rel="noopener"><mat-icon>search</mat-icon>Buscar en YouTube</a>
      </div>
      <mat-form-field class="full" subscriptSizing="dynamic" style="margin-top:12px">
        <mat-label>Enlace del video (YouTube)</mat-label>
        <input matInput type="url" [(ngModel)]="url" placeholder="https://youtu.be/…">
      </mat-form-field>
      <mat-form-field class="full" subscriptSizing="dynamic" style="margin-top:8px">
        <mat-label>Mis notas</mat-label>
        <textarea matInput rows="2" [(ngModel)]="notes" placeholder="Peso, ajuste de la máquina, sensaciones…"></textarea>
      </mat-form-field>
      <p class="muted" style="margin-top:8px">Fotos: free-exercise-db (dominio público).</p>
    </mat-dialog-content>
    <mat-dialog-actions>
      <button matButton mat-dialog-close>Cerrar</button>
      <button matButton="filled" (click)="save()">Guardar</button>
    </mat-dialog-actions>
  `,
})
export class ExerciseDetail {
  readonly ex = inject<Exercise>(MAT_DIALOG_DATA);
  private store = inject(ExerciseNotesService);
  private toast = inject(ToastService);
  private sanitizer = inject(DomSanitizer);

  readonly search = youtubeSearch(this.ex);
  readonly inRoutine = routineData.filter(d => baseItemsOfDay(d).some(i => slotsUsing(this.ex).includes(i.id))).map(d => `${d.day} · ${d.title}`);
  url = this.store.get(this.ex.id)?.videoUrl || '';
  notes = this.store.get(this.ex.id)?.notes || '';
  private saved = signal(this.url);
  readonly videoSrc = computed(() => {
    const id = youtubeId(this.saved());
    // El id se valida con una expresión estricta (11 caracteres seguros) antes de marcar la URL como confiable.
    return id ? this.sanitizer.bypassSecurityTrustResourceUrl(`https://www.youtube-nocookie.com/embed/${id}?rel=0`) : null;
  });

  img(n: 0 | 1) { return imgUrl(this.ex, n); }
  save() {
    const u = this.url.trim(), n = this.notes.trim();
    if (u && !youtubeId(u)) { this.toast.say('Pega un enlace de YouTube válido'); return; }
    this.store.save(this.ex.id, u || null, n || null);
    this.saved.set(u);
    this.toast.say('Guardado');
  }
}

import { Injectable, inject, signal } from '@angular/core';
import { ApiService } from '../core/api.service';

export interface ExerciseNote { exId: string; videoUrl: string | null; notes: string | null }
const URL = '/api/exercise-notes';

/** Video y notas propias por ejercicio (se guardan en el servidor; funcionan sin conexión con la cola). */
@Injectable({ providedIn: 'root' })
export class ExerciseNotesService {
  private api = inject(ApiService);
  readonly notes = signal<Record<string, ExerciseNote>>(this.toMap(this.api.cached<ExerciseNote[]>(URL) || []));
  private loaded = false;

  private toMap(list: ExerciseNote[]) { return Object.fromEntries(list.map(n => [n.exId, n])); }
  async load() {
    if (this.loaded) return;
    const d = await this.api.getCached<ExerciseNote[]>(URL).catch(() => null);
    if (d) { this.notes.set(this.toMap(d)); this.loaded = true; }
  }
  get(id: string) { return this.notes()[id] || null; }
  save(id: string, videoUrl: string | null, notes: string | null) {
    this.notes.update(m => {
      const n = { ...m };
      if (!videoUrl && !notes) delete n[id]; else n[id] = { exId: id, videoUrl, notes };
      return n;
    });
    this.api.setCache(URL, Object.values(this.notes()));
    this.api.queue('PUT', `${URL}/${encodeURIComponent(id)}`, { videoUrl, notes });
  }
}

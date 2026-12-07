import { Component, computed, inject, input, OnInit, signal, TemplateRef, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatBottomSheet } from '@angular/material/bottom-sheet';
import { SheetCtl } from '../core/sheet';
import { ApiService } from '../core/api.service';
import { ToastService } from '../core/toast.service';
import { addDays, parseNum, pad } from '../core/util';

interface Daily { date: string; steps: number | null; distance_m: number | null; active_kcal: number | null }
interface Session { key: string; kind: 'exercise' | 'sleep'; type: string | null; start_time: string; end_time: string; duration_s: number | null; steps: number | null; distance_m: number | null; avg_hr: number | null; date: string }
interface Activity { daily: Daily[]; sessions: Session[]; lastSync: { at: string } | null; settings: { stepsGoal?: number } }
interface HcConfig { path: string; header: string; token: string; lastSync: { at: string; samples: number; sessions: number } | null }

const URL = '/api/activity?days=60';
const TYPES: Record<string, string> = {
  walking: 'Caminata', running: 'Carrera', running_treadmill: 'Cinta', strength_training: 'Fuerza', weightlifting: 'Pesas',
  swimming_pool: 'Natación (piscina)', swimming_open_water: 'Natación', biking: 'Bicicleta', biking_stationary: 'Bicicleta estática',
  yoga: 'Yoga', pilates: 'Pilates', hiking: 'Caminata de montaña', elliptical: 'Elíptica', stretching: 'Estiramiento',
  calisthenics: 'Calistenia', high_intensity_interval_training: 'HIIT', other_workout: 'Entrenamiento',
};

@Component({
  selector: 'app-activity',
  imports: [FormsModule, MatButtonModule, MatCardModule, MatIconModule, MatListModule, MatProgressBarModule, MatFormFieldModule, MatInputModule],
  template: `
    <mat-card appearance="outlined">
      <mat-card-header>
        <mat-icon mat-card-avatar>directions_walk</mat-icon>
        <mat-card-title>Actividad</mat-card-title>
        <mat-card-subtitle>{{ data()?.lastSync ? 'Sincronizado ' + ago(data()!.lastSync!.at) : 'Automática desde tu celular' }}</mat-card-subtitle>
      </mat-card-header>
      <mat-card-content>
        @if (!data()?.lastSync) {
          <p>Conecta Health Connect para que tus pasos, caminatas y sueño se registren solos.</p>
        } @else {
          <div class="row"><span class="big">{{ fmt(today()?.steps) }}</span><span class="muted">/ {{ fmt(goal()) }} pasos</span></div>
          <mat-progress-bar mode="determinate" [value]="pct()" />
          <p class="muted num">
            {{ today()?.distance_m ? (today()!.distance_m! / 1000).toFixed(2) + ' km' : '— km' }}
            · {{ today()?.active_kcal ? today()!.active_kcal + ' kcal activas' : '— kcal activas' }}
          </p>
          @if (daySessions().length) {
            <mat-list>
              @for (s of daySessions(); track s.key) {
                <mat-list-item>
                  <mat-icon matListItemIcon>{{ s.kind === 'sleep' ? 'bedtime' : 'fitness_center' }}</mat-icon>
                  <span matListItemTitle>{{ s.kind === 'sleep' ? 'Sueño' : typeName(s.type) }} · {{ dur(s.duration_s) }}</span>
                  <span matListItemLine class="num">{{ hm(s.start_time) }}–{{ hm(s.end_time) }}{{ s.avg_hr ? ' · ' + s.avg_hr + ' lpm' : '' }}{{ s.steps ? ' · ' + fmt(s.steps) + ' pasos' : '' }}</span>
                </mat-list-item>
              }
            </mat-list>
          }
          <div class="steps-bars" aria-label="Pasos de los últimos 7 días">
            @for (b of bars(); track b.date) {
              <div class="bar" [attr.title]="b.date + ': ' + fmt(b.steps) + ' pasos'">
                <div class="fill" [class.low]="b.steps < goal()" [style.height.%]="b.h"></div>
                <span class="lbl">{{ b.lbl }}</span>
              </div>
            }
          </div>
          <p class="muted">Promedio 7 días: {{ fmt(avg7()) }} pasos</p>
        }
      </mat-card-content>
      <mat-card-actions>
        <button matButton="tonal" (click)="openSetup()"><mat-icon>settings</mat-icon>{{ data()?.lastSync ? 'Configurar' : 'Conectar celular' }}</button>
        @if (data()?.lastSync) { <button matButton (click)="load()"><mat-icon>refresh</mat-icon>Actualizar</button> }
      </mat-card-actions>
    </mat-card>

    <ng-template #setupTpl>
      <h2 class="title-m" style="margin:8px 0">Conectar Health Connect</h2>
      <ol class="ex-steps">
        <li>En Google Health (o Fit), activa compartir datos con <b>Health Connect</b>.</li>
        <li>Instala <b>HC Webhook</b> desde Google Play (gratis, código abierto).</li>
        <li>En HC Webhook → Webhooks → agrega esta URL, formato JSON:</li>
      </ol>
      <div class="code-box">{{ fullUrl() }}</div>
      <div class="row"><button matButton (click)="copy(fullUrl())"><mat-icon>content_copy</mat-icon>Copiar URL</button></div>
      <p>Agrega un encabezado personalizado <b>{{ cfg()?.header }}</b> con este valor:</p>
      <div class="code-box">{{ cfg()?.token || '…' }}</div>
      <div class="row wrap">
        <button matButton (click)="copy(cfg()?.token || '')"><mat-icon>content_copy</mat-icon>Copiar token</button>
        <button matButton (click)="newToken()"><mat-icon>autorenew</mat-icon>Nuevo token</button>
      </div>
      <ol class="ex-steps" start="4">
        <li>En Data Types activa Pasos, Distancia, Calorías activas, Ejercicio, Sueño y Peso. En Pasos usa resolución de 15 min con «Count overlapping apps once».</li>
        <li>Elige sincronización cada 1 hora (o la que prefieras) y toca <b>Test</b> / <b>Sync now</b>.</li>
      </ol>
      <p class="muted">Última recepción: {{ cfg()?.lastSync ? ago(cfg()!.lastSync!.at) + ' · ' + cfg()!.lastSync!.samples + ' registros' : 'aún ninguna' }}. El peso que llegue de Health Connect se guarda en tu registro de peso.</p>
      <mat-form-field class="full">
        <mat-label>Meta diaria de pasos</mat-label>
        <input matInput inputmode="numeric" [(ngModel)]="goalInput">
      </mat-form-field>
      <div class="row">
        <span class="spacer"></span>
        <button matButton (click)="sheet.close()">Cerrar</button>
        <button matButton="filled" (click)="saveGoal()">Guardar meta</button>
      </div>
    </ng-template>
  `,
})
export class ActivityCard implements OnInit {
  private api = inject(ApiService);
  private toast = inject(ToastService);
  readonly sheet = new SheetCtl(inject(MatBottomSheet));
  private setupTpl = viewChild.required<TemplateRef<unknown>>('setupTpl');

  /** Día mostrado (YYYY-MM-DD), el mismo que elige la página de Salud. */
  readonly day = input.required<string>();
  readonly data = signal<Activity | null>(this.api.cached<Activity>(URL));
  readonly cfg = signal<HcConfig | null>(null);
  goalInput = '';

  readonly goal = computed(() => this.data()?.settings?.stepsGoal || 8000);
  private byDate = computed(() => new Map((this.data()?.daily || []).map(d => [d.date, d])));
  readonly today = computed(() => this.byDate().get(this.day()) || null);
  readonly pct = computed(() => Math.min(100, ((this.today()?.steps || 0) / this.goal()) * 100));
  readonly daySessions = computed(() => (this.data()?.sessions || []).filter(s => s.date === this.day()));
  readonly bars = computed(() => {
    const ds = Array.from({ length: 7 }, (_, i) => addDays(this.day(), i - 6));
    const vals = ds.map(d => this.byDate().get(d)?.steps || 0);
    const max = Math.max(this.goal(), ...vals);
    return ds.map((d, i) => ({ date: d, steps: vals[i], h: (vals[i] / max) * 100,
      lbl: new Date(d + 'T12:00:00').toLocaleDateString('es-PE', { weekday: 'short' }).slice(0, 2) }));
  });
  readonly avg7 = computed(() => {
    const v = this.bars().map(b => b.steps).filter(x => x > 0);
    return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : 0;
  });
  readonly fullUrl = computed(() => location.origin + (this.cfg()?.path || '/api/hc/webhook'));

  ngOnInit() { this.load(); }
  async load() {
    const d = await this.api.getCached<Activity>(URL).catch(() => null);
    if (d) this.data.set(d);
  }
  async openSetup() {
    this.goalInput = String(this.goal());
    this.sheet.open(this.setupTpl());
    try { this.cfg.set(await this.api.get<HcConfig>('/api/hc/config')); } catch { this.toast.say('Necesitas conexión para ver el token'); }
  }
  async newToken() {
    if (!confirm('El token anterior dejará de funcionar. ¿Crear uno nuevo?')) return;
    const r = await this.api.post<{ token: string }>('/api/hc/token');
    this.cfg.update(c => (c ? { ...c, token: r.token } : c));
    this.toast.say('Token nuevo: actualízalo en HC Webhook');
  }
  async copy(t: string) {
    try { await navigator.clipboard.writeText(t); this.toast.say('Copiado'); } catch { this.toast.say('No se pudo copiar'); }
  }
  saveGoal() {
    const g = Math.round(parseNum(this.goalInput) || 0);
    if (g < 500 || g > 100000) { this.toast.say('Pon una meta entre 500 y 100 000'); return; }
    this.data.update(d => (d ? { ...d, settings: { ...d.settings, stepsGoal: g } } : d));
    this.api.queue('PUT', '/api/settings/activity', { value: { stepsGoal: g } });
    this.sheet.close();
  }

  fmt(n: number | null | undefined) { return n == null ? '—' : n.toLocaleString('es-PE'); }
  hm(t: string) { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
  dur(s: number | null) { if (!s) return '—'; const m = Math.round(s / 60); return m >= 60 ? `${Math.floor(m / 60)} h ${pad(m % 60)} min` : `${m} min`; }
  typeName(t: string | null) {
    const k = String(t || '').toLowerCase().replace(/^exercise_type_/, '');
    return TYPES[k] || (k ? k.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()) : 'Ejercicio');
  }
  ago(iso: string) {
    const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (m < 1) return 'hace un momento';
    if (m < 60) return `hace ${m} min`;
    if (m < 48 * 60) return `hace ${Math.round(m / 60)} h`;
    return `hace ${Math.round(m / 1440)} días`;
  }
}

import { Component, computed, inject, signal, OnInit, TemplateRef, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatChipsModule } from '@angular/material/chips';
import { MatListModule } from '@angular/material/list';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatBottomSheet } from '@angular/material/bottom-sheet';
import { SheetCtl } from '../core/sheet';
import { ApiService } from '../core/api.service';
import { ToastService } from '../core/toast.service';
import { localDate, addDays, pad, parseNum, uuid } from '../core/util';
import { ActivityCard } from './activity';
import { RemindersCard } from './reminders';

type Slot = 'desayuno' | 'almuerzo' | 'snack' | 'cena';
interface Meal { id: string; date: string; name: string; protein: number; kcal: number; carbs?: number; fat?: number; slot?: Slot | null; grams?: number | null; productId?: string | null; t: string }
interface Preset { n: string; p: number; k: number; c?: number; f?: number }
interface Goals { protein?: number; water?: number; kcal?: number; carbs?: number; fat?: number }
interface HealthData { meals: Meal[]; water: { date: string; ml: number }[]; weight: { date: string; kg: number }[]; settings: { presets?: Preset[]; goals?: Goals } }
interface ProductLite { id: string; name: string; brand: string | null; protein: number | null; kcal: number | null; carbs: number | null; fat: number | null; serving_g: number | null; unit: string }
export const SLOTS: { key: Slot; label: string; icon: string }[] = [
  { key: 'desayuno', label: 'Desayuno', icon: 'bakery_dining' },
  { key: 'almuerzo', label: 'Almuerzo', icon: 'lunch_dining' },
  { key: 'snack', label: 'Snacks', icon: 'nutrition' },
  { key: 'cena', label: 'Cena', icon: 'dinner_dining' },
];
/** Momento del día según la hora (entrenas 6–7 am: lo de antes de las 10:30 cuenta como desayuno). */
export function slotFor(d: Date = new Date()): Slot {
  const h = d.getHours() + d.getMinutes() / 60;
  return h < 10.5 ? 'desayuno' : h < 15.5 ? 'almuerzo' : h < 18.5 ? 'snack' : 'cena';
}

// Valores aproximados por porción (editables desde la app).
const DEFAULT_PRESETS: Preset[] = [
  { n: 'Pollo sancochado 150 g', p: 46, k: 240, c: 0, f: 5 },
  { n: 'Lechuga (porción)', p: 1, k: 10, c: 2, f: 0 },
  { n: 'Yogur griego 170 g', p: 17, k: 120, c: 6, f: 3 },
  { n: 'Avena 40 g', p: 5, k: 150, c: 27, f: 3 },
  { n: 'Fruta congelada 150 g', p: 1, k: 75, c: 18, f: 0 },
  { n: 'Huevo', p: 6, k: 70, c: 0, f: 5 },
];
const CACHE = 'health';

@Component({ selector: 'app-health', imports: [ActivityCard, RemindersCard, FormsModule, MatButtonModule, MatCardModule, MatIconModule, MatProgressBarModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatChipsModule, MatListModule, MatCheckboxModule], templateUrl: './health.html' })
export class Health implements OnInit {
  private api = inject(ApiService);
  private toast = inject(ToastService);
  private sheetCtl = new SheetCtl(inject(MatBottomSheet));
  private foodTpl = viewChild.required<TemplateRef<unknown>>('foodTpl');
  private goalsTpl = viewChild.required<TemplateRef<unknown>>('goalsTpl');

  readonly meals = signal<Meal[]>([]);
  readonly water = signal<Record<string, number>>({});
  readonly weight = signal<Record<string, number>>({});
  readonly presets = signal<Preset[]>(DEFAULT_PRESETS);
  readonly goals = signal<Goals>({});
  readonly products = signal<ProductLite[]>(this.api.cached<ProductLite[]>('/api/products') || []);
  readonly day = signal(localDate());
  readonly editMode = signal(false);

  // Hoja de comida
  readonly foodOpen = signal(false);
  food = { name: '', protein: '', kcal: '', carbs: '', fat: '', slot: slotFor() as Slot, save: false, productId: '', grams: '' };
  readonly editingPreset = signal(-1);
  // Hoja de metas
  readonly goalsOpen = signal(false);
  goalForm = { protein: '', water: '', kcal: '', carbs: '', fat: '' };
  readonly weightInput = signal('');
  readonly weekly = signal<Record<string, number | null> | null>(this.api.cached('/api/weekly'));

  readonly today = localDate();
  readonly dayMeals = computed(() => this.meals().filter(m => m.date === this.day()));
  readonly protein = computed(() => this.dayMeals().reduce((s, m) => s + (m.protein || 0), 0));
  readonly kcal = computed(() => this.dayMeals().reduce((s, m) => s + (m.kcal || 0), 0));
  readonly carbs = computed(() => this.dayMeals().reduce((s, m) => s + (m.carbs || 0), 0));
  readonly fat = computed(() => this.dayMeals().reduce((s, m) => s + (m.fat || 0), 0));
  readonly slots = SLOTS;
  /** Comidas del día agrupadas por momento (las antiguas sin momento se ubican por la hora). */
  readonly bySlot = computed(() => SLOTS.map(sl => {
    const ms = this.dayMeals().filter(m => (m.slot || slotFor(new Date(m.t))) === sl.key);
    return { ...sl, meals: ms, kcal: ms.reduce((s, m) => s + (m.kcal || 0), 0), protein: ms.reduce((s, m) => s + (m.protein || 0), 0) };
  }));
  /** Barras de macros: solo las que tienen meta, más proteína siempre. */
  readonly macros = computed(() => {
    const g = this.goals();
    return [
      { label: 'Calorías', v: this.kcal(), goal: g.kcal || 0, unit: 'kcal' },
      { label: 'Proteína', v: this.protein(), goal: this.protGoal(), unit: 'g' },
      { label: 'Carbohidratos', v: this.carbs(), goal: g.carbs || 0, unit: 'g' },
      { label: 'Grasa', v: this.fat(), goal: g.fat || 0, unit: 'g' },
    ];
  });
  /** Lo que más comes (últimos 30 días) y aún no es botón rápido. */
  readonly frequent = computed(() => {
    const from = addDays(this.today, -30), names = new Set(this.presets().map(p => p.n.toLowerCase()));
    const count = new Map<string, { m: Meal; n: number }>();
    for (const m of this.meals()) {
      if (m.date < from || names.has(m.name.toLowerCase())) continue;
      const k = m.name.toLowerCase(), c = count.get(k);
      if (c) { c.n++; if (m.t > c.m.t) c.m = m; } else count.set(k, { m, n: 1 });
    }
    return [...count.values()].filter(x => x.n >= 2).sort((a, b) => b.n - a.n).slice(0, 6).map(x => x.m);
  });
  readonly yesterdayMeals = computed(() => this.meals().filter(m => m.date === addDays(this.day(), -1)));
  readonly latestWeight = computed(() => { const ks = Object.keys(this.weight()).sort(); return ks.length ? this.weight()[ks[ks.length - 1]] : null; });
  readonly protGoal = computed(() => this.goals().protein || (this.latestWeight() ? Math.round(this.latestWeight()! * 1.6) : 120));
  readonly waterGoal = computed(() => this.goals().water || 2500);
  readonly dayWater = computed(() => this.water()[this.day()] || 0);
  readonly dateLabel = computed(() => {
    const d = this.day();
    if (d === this.today) return 'Hoy';
    if (d === addDays(this.today, -1)) return 'Ayer';
    return new Date(d + 'T12:00:00').toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'short' });
  });

  ngOnInit() {
    const c = this.api.cached<HealthData>(CACHE);
    if (c) this.apply(c);
    this.load();
  }
  private async load() {
    await this.api.flush();
    if (this.api.pending() > 0) return;
    try {
      const d = await this.api.get<HealthData>('/api/health-data?from=' + addDays(this.today, -120));
      this.api.setCache(CACHE, d); this.apply(d);
    } catch { /* sin señal: usa copia */ }
    this.api.getCached<Record<string, number | null>>('/api/weekly').then(w => w && this.weekly.set(w)).catch(() => {});
    const p = await this.api.getCached<ProductLite[]>('/api/products').catch(() => null);
    if (p) this.products.set(p);
  }
  private apply(d: HealthData) {
    this.meals.set(d.meals);
    this.water.set(Object.fromEntries(d.water.map(w => [w.date, w.ml])));
    this.weight.set(Object.fromEntries(d.weight.map(w => [w.date, w.kg])));
    this.presets.set(d.settings.presets || DEFAULT_PRESETS);
    this.goals.set(d.settings.goals || {});
    this.weightInput.set(this.weight()[this.day()] != null ? String(this.weight()[this.day()]) : '');
  }
  private saveCache() {
    this.api.setCache(CACHE, {
      meals: this.meals(),
      water: Object.entries(this.water()).map(([date, ml]) => ({ date, ml })),
      weight: Object.entries(this.weight()).map(([date, kg]) => ({ date, kg })),
      settings: { presets: this.presets(), goals: this.goals() },
    } satisfies HealthData);
  }

  moveDay(n: number) {
    const d = addDays(this.day(), n);
    if (d > this.today) return;
    this.day.set(d);
    this.weightInput.set(this.weight()[d] != null ? String(this.weight()[d]) : '');
  }
  time(t: string) { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }

  /* ---------- Comidas ---------- */
  private addMeal(m: Omit<Meal, 'id' | 'date' | 't'>, quiet = false) {
    const meal: Meal = { slot: slotFor(), ...m, id: uuid(), date: this.day(), t: new Date().toISOString() };
    this.meals.update(x => [...x, meal]); this.saveCache();
    this.api.queue('PUT', '/api/meals/' + meal.id, meal);
    if (!quiet) this.toast.say(`+ ${Math.round(meal.protein)} g proteína`);
  }
  repeat(m: Meal) { this.addMeal({ name: m.name, protein: m.protein, kcal: m.kcal, carbs: m.carbs || 0, fat: m.fat || 0, grams: m.grams ?? null, productId: m.productId ?? null }); }
  /** Copia las comidas de ayer al día que estás viendo, en su mismo momento del día. */
  repeatYesterday() {
    const ms = this.yesterdayMeals();
    if (!ms.length) return;
    ms.forEach(m => this.addMeal({ name: m.name, protein: m.protein, kcal: m.kcal, carbs: m.carbs || 0, fat: m.fat || 0, slot: m.slot || slotFor(new Date(m.t)), grams: m.grams ?? null, productId: m.productId ?? null }, true));
    this.toast.say(`${ms.length} comidas copiadas de ayer`);
  }
  tapPreset(i: number) {
    if (this.editMode()) return this.editPreset(i);
    const x = this.presets()[i];
    this.addMeal({ name: x.n, protein: x.p, kcal: x.k || 0, carbs: x.c || 0, fat: x.f || 0 });
  }
  removeMeal(m: Meal) {
    this.meals.update(x => x.filter(y => y.id !== m.id)); this.saveCache();
    this.api.queue('DELETE', '/api/meals/' + m.id);
  }
  openFood(slot: Slot = slotFor()) {
    this.editingPreset.set(-1);
    this.food = { name: '', protein: '', kcal: '', carbs: '', fat: '', slot, save: false, productId: '', grams: '' };
    this.showFood();
  }
  editPreset(i: number) {
    const x = this.presets()[i];
    this.editingPreset.set(i);
    const st = (v?: number) => (v ? String(v) : '');
    this.food = { name: x.n, protein: String(x.p), kcal: st(x.k), carbs: st(x.c), fat: st(x.f), slot: slotFor(), save: false, productId: '', grams: '' };
    this.showFood();
  }
  private showFood() { this.foodOpen.set(true); this.sheetCtl.open(this.foodTpl(), () => this.foodOpen.set(false)); }
  closeSheet() { this.sheetCtl.close(); }
  /** Al elegir un producto guardado, calcula proteína y calorías por los gramos. */
  fromProduct() {
    const p = this.products().find(x => x.id === this.food.productId);
    if (!p) return;
    if (!this.food.grams) this.food.grams = String(p.serving_g || 100);
    const g = parseNum(this.food.grams) || 0;
    this.food.name = `${p.name}${p.brand ? ' (' + p.brand + ')' : ''} ${g} ${p.unit}`;
    this.food.protein = p.protein != null ? String(+(p.protein * g / 100).toFixed(1)) : '';
    this.food.kcal = p.kcal != null ? String(Math.round(p.kcal * g / 100)) : '';
    this.food.carbs = p.carbs != null ? String(+(p.carbs * g / 100).toFixed(1)) : '';
    this.food.fat = p.fat != null ? String(+(p.fat * g / 100).toFixed(1)) : '';
  }
  saveFood() {
    const n = this.food.name.trim(), p = parseNum(this.food.protein), k = parseNum(this.food.kcal) || 0;
    const c = parseNum(this.food.carbs) || 0, f = parseNum(this.food.fat) || 0;
    if (!n || p === null) { this.toast.say('Pon nombre y proteína'); return; }
    const ei = this.editingPreset();
    if (ei >= 0) {
      this.setPresets(this.presets().map((x, i) => (i === ei ? { n, p, k, c, f } : x)));
    } else {
      this.addMeal({ name: n, protein: p, kcal: k, carbs: c, fat: f, slot: this.food.slot, grams: parseNum(this.food.grams), productId: this.food.productId || null });
      if (this.food.save) this.setPresets([...this.presets(), { n, p, k, c, f }]);
    }
    this.closeSheet();
  }
  deletePreset() {
    const ei = this.editingPreset(); if (ei < 0) return;
    this.setPresets(this.presets().filter((_, i) => i !== ei));
    this.closeSheet();
  }
  resetPresets() {
    if (!confirm('¿Volver a los botones rápidos por defecto?')) return;
    this.setPresets(DEFAULT_PRESETS); this.closeSheet();
  }
  private setPresets(p: Preset[]) {
    this.presets.set(p); this.saveCache();
    this.api.queue('PUT', '/api/settings/presets', { value: p });
  }

  /* ---------- Agua y peso ---------- */
  addWater(ml: number) {
    const d = this.day(), v = Math.max(0, (this.water()[d] || 0) + ml);
    this.water.update(w => ({ ...w, [d]: v })); this.saveCache();
    this.api.queue('PUT', '/api/water/' + d, { ml: v });
  }
  saveWeight() {
    const v = parseNum(this.weightInput()), d = this.day();
    if (v !== null && (v < 30 || v > 300)) { this.toast.say('Revisa el valor'); return; }
    this.weight.update(w => { const n = { ...w }; if (v === null) delete n[d]; else n[d] = v; return n; });
    this.saveCache();
    this.api.queue('PUT', '/api/weight/' + d, { kg: v });
    if (v !== null) this.toast.say('Peso guardado');
  }
  readonly weightMeta = computed(() => {
    const w = this.weight(), ks = Object.keys(w).sort(), last = this.latestWeight();
    if (!last) return '';
    const recent = ks.filter(d => d >= addDays(this.today, -30));
    const diff = recent.length > 1 ? w[recent[recent.length - 1]] - w[recent[0]] : null;
    return `${last} kg${diff !== null ? ` · ${diff > 0 ? '+' : ''}${diff.toFixed(1)} en 30 d` : ''}`;
  });
  readonly chart = computed(() => {
    const w = this.weight(), ks = Object.keys(w).sort().slice(-30);
    if (ks.length < 2) return null;
    const vs = ks.map(d => w[d]), mn = Math.min(...vs) - 0.5, mx = Math.max(...vs) + 0.5;
    const t0 = new Date(ks[0]).getTime(), t1 = new Date(ks[ks.length - 1]).getTime();
    const X = (d: string) => 8 + ((new Date(d).getTime() - t0) / Math.max(1, t1 - t0)) * 284;
    const Y = (v: number) => 108 - ((v - mn) / (mx - mn)) * 96;
    const pts = ks.map(d => ({ x: +X(d).toFixed(1), y: +Y(w[d]).toFixed(1) }));
    return { pts, line: pts.map(p => `${p.x},${p.y}`).join(' '), mn: mn.toFixed(1), mx: mx.toFixed(1) };
  });

  /* ---------- Rachas ---------- */
  /** Días seguidos que cumplen la condición, contando desde hoy (o desde ayer si hoy aún no). */
  private streak(ok: (d: string) => boolean) {
    let d = ok(this.today) ? this.today : addDays(this.today, -1), n = 0;
    while (ok(d) && n < 400) { n++; d = addDays(d, -1); }
    return n;
  }
  readonly streaks = computed(() => {
    const log = new Set((this.api.cached<{ date: string }[]>('/api/sets') || []).map(e => e.date));
    const prot = new Map<string, number>();
    this.meals().forEach(m => prot.set(m.date, (prot.get(m.date) || 0) + (m.protein || 0)));
    return [
      { icon: 'local_fire_department', n: this.streak(d => log.has(d)), s: 'días seguidos entrenando' },
      { icon: 'egg_alt', n: this.streak(d => (prot.get(d) || 0) >= this.protGoal()), s: 'días con tu meta de proteína' },
      { icon: 'water_drop', n: this.streak(d => (this.water()[d] || 0) >= this.waterGoal()), s: 'días con tu meta de agua' },
    ];
  });
  /** Diferencia con la semana anterior, como texto. */
  vs(a: number | null | undefined, b: number | null | undefined, unit = '', dec = 0) {
    if (a == null || b == null) return '';
    const d = a - b;
    return ` · ${d >= 0 ? '+' : ''}${dec ? d.toFixed(dec) : Math.round(d)}${unit} vs. semana anterior`;
  }

  /* ---------- Resumen 7 días ---------- */
  readonly stats = computed(() => {
    const days = Array.from({ length: 7 }, (_, i) => addDays(this.today, -i));
    const log = this.api.cached<{ date: string }[]>('/api/sets') || [];
    const wk = log.filter(e => days.includes(e.date));
    const protBy = (d: string) => this.meals().filter(m => m.date === d).reduce((s, m) => s + (m.protein || 0), 0);
    const withFood = days.filter(d => this.meals().some(m => m.date === d));
    const avgP = withFood.length ? Math.round(withFood.reduce((s, d) => s + protBy(d), 0) / withFood.length) : 0;
    const hitP = withFood.filter(d => protBy(d) >= this.protGoal()).length;
    const withWater = days.filter(d => this.water()[d]);
    const avgW = withWater.length ? Math.round(withWater.reduce((s, d) => s + this.water()[d], 0) / withWater.length) : 0;
    const w = this.weekly() || {};
    const out = [
      { b: `${new Set(wk.map(e => e.date)).size}/7`, s: `días entrenados · ${wk.length} series${this.vs(new Set(wk.map(e => e.date)).size, w['train_prev'] as number, ' d')}` },
      { b: `${avgP} g`, s: `proteína promedio · meta cumplida ${hitP} d${this.vs(avgP, w['protein_prev'] as number, ' g')}` },
      { b: `${avgW} ml`, s: 'agua promedio' },
      { b: w['weight'] != null ? `${w['weight']} kg` : this.latestWeight() ? `${this.latestWeight()} kg` : '—', s: w['weight'] != null ? `peso promedio${this.vs(w['weight'], w['weight_prev'], ' kg', 1)}` : 'último peso' },
    ];
    if (w['steps'] != null) out.push({ b: (w['steps'] as number).toLocaleString('es-PE'), s: `pasos al día${this.vs(w['steps'], w['steps_prev'])}` });
    return out;
  });

  /* ---------- Metas ---------- */
  openGoals() {
    const g = this.goals(), st = (v?: number) => (v ? String(v) : '');
    this.goalForm = { protein: String(this.protGoal()), water: String(this.waterGoal()), kcal: st(g.kcal), carbs: st(g.carbs), fat: st(g.fat) }; this.goalsOpen.set(true); this.sheetCtl.open(this.goalsTpl(), () => this.goalsOpen.set(false)); }
  goalHint() {
    const w = this.latestWeight();
    return w ? `Referencia general para quien entrena fuerza: 1.6–2.0 g por kg ≈ ${Math.round(w * 1.6)}–${Math.round(w * 2)} g con ${w} kg.` : 'Registra tu peso para ver una referencia según tus kg.';
  }
  saveGoals() {
    const v = (s: string) => { const n = parseNum(s); return n && n > 0 ? Math.round(n) : 0; };
    const g: Goals = { protein: v(this.goalForm.protein), water: v(this.goalForm.water), kcal: v(this.goalForm.kcal), carbs: v(this.goalForm.carbs), fat: v(this.goalForm.fat) };
    this.goals.set(g); this.saveCache();
    this.api.queue('PUT', '/api/settings/goals', { value: g });
    this.closeSheet();
  }
  pct(a: number, b: number) { return Math.min(100, (a / b) * 100); }
  round(n: number) { return Math.round(n); }
}

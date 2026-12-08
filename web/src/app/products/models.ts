export interface PriceLite { price: number; qty: number | null; is_offer: boolean; offer_note?: string | null; date: string; valid_until?: string | null; store: string | null }
export interface Product {
  id: string; name: string; brand: string | null; category: string | null; unit: 'g' | 'ml';
  kcal: number | null; protein: number | null; carbs: number | null; sugar: number | null; fat: number | null;
  sat_fat: number | null; fiber: number | null; sodium: number | null; serving_g: number | null;
  rating: number | null; notes: string | null; photo: string | null; barcode?: string | null; nutriscore?: string | null; alert_price?: number | null;
  label?: any; label_ref?: string | null; label_at?: string | null;
  last_price: PriceLite | null; best_price: PriceLite | null;
  photos?: { id: string; kind: string; file: string }[];
  prices?: (PriceLite & { id: string; photo: string | null })[];
}
export const NUTRI_FIELDS: { key: keyof Product; label: string; unit: string }[] = [
  { key: 'kcal', label: 'Calorías', unit: 'kcal' },
  { key: 'protein', label: 'Proteína', unit: 'g' },
  { key: 'carbs', label: 'Carbohidratos', unit: 'g' },
  { key: 'sugar', label: 'Azúcares', unit: 'g' },
  { key: 'fat', label: 'Grasa total', unit: 'g' },
  { key: 'sat_fat', label: 'Grasa saturada', unit: 'g' },
  { key: 'fiber', label: 'Fibra', unit: 'g' },
  { key: 'sodium', label: 'Sodio', unit: 'mg' },
];
/** Precio por kg o litro. */
export const perKg = (p: PriceLite | null) => (p && p.qty ? (p.price / p.qty) * 1000 : null);
/** Gramos de proteína que compras por cada sol. */
export function proteinPerSol(prod: Product, p: PriceLite | null = prod.best_price) {
  if (!p || !p.qty || !p.price || prod.protein == null) return null;
  return (prod.protein * p.qty) / 100 / p.price;
}
/** Gramos de proteína por cada 100 kcal (densidad proteica). */
export const proteinPer100kcal = (p: Product) => (p.protein != null && p.kcal ? (p.protein / p.kcal) * 100 : null);

const pts = (v: number, th: number[]) => th.filter(t => v > t).length;
/**
 * Nutri-Score: el de Open Food Facts si existe; si no, una estimación con el algoritmo 2023 para alimentos sólidos
 * (sin el % de frutas y verduras, que no está en la etiqueta). Bebidas: solo el de Open Food Facts.
 */
export function nutriScore(p: Pick<Product, 'kcal' | 'sugar' | 'sat_fat' | 'sodium' | 'fiber' | 'protein' | 'unit'> & { nutriscore?: string | null }): { grade: string; estimated: boolean } | null {
  if (p.nutriscore) return { grade: p.nutriscore.toUpperCase(), estimated: false };
  if (p.unit !== 'g' || p.kcal == null || p.sugar == null || p.sat_fat == null || p.sodium == null) return null;
  const neg = pts(p.kcal * 4.184, [335, 670, 1005, 1340, 1675, 2010, 2345, 2680, 3015, 3350])
    + pts(p.sugar, [3.4, 6.8, 10, 14, 17, 20, 24, 27, 31, 34, 37, 41, 44, 48, 51])
    + pts(p.sat_fat, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    + pts((p.sodium * 2.5) / 1000, Array.from({ length: 20 }, (_, i) => +(0.2 * (i + 1)).toFixed(1)));
  const fib = pts(p.fiber ?? 0, [3.0, 4.1, 5.2, 6.3, 7.4]);
  const prot = neg >= 11 ? 0 : pts(p.protein ?? 0, [2.4, 4.8, 7.2, 9.6, 12, 14, 17]);
  const score = neg - fib - prot;
  const grade = score <= 0 ? 'A' : score <= 2 ? 'B' : score <= 10 ? 'C' : score <= 18 ? 'D' : 'E';
  return { grade, estimated: true };
}
/** ¿El precio por kg/L está en o bajo tu precio objetivo? */
export const underTarget = (prod: Pick<Product, 'alert_price'>, p: PriceLite | null) => {
  const k = perKg(p);
  return !!prod.alert_price && k != null && k <= prod.alert_price;
};

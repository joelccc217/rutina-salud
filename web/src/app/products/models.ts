export interface PriceLite { price: number; qty: number | null; is_offer: boolean; offer_note?: string | null; date: string; valid_until?: string | null; store: string | null }
export interface Product {
  id: string; name: string; brand: string | null; category: string | null; unit: 'g' | 'ml';
  kcal: number | null; protein: number | null; carbs: number | null; sugar: number | null; fat: number | null;
  sat_fat: number | null; fiber: number | null; sodium: number | null; serving_g: number | null;
  rating: number | null; notes: string | null; photo: string | null; barcode?: string | null; nutriscore?: string | null;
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

import { resolveItem, slotOf, swappedItem } from './swaps';
import { exerciseForRoutine } from '../exercises/exercise.data';

export interface Item {
  id: string; num: string; name: string; ref?: string; sets: string; rest: number; tip: string;
  bw?: boolean; simple?: boolean; noTrack?: boolean;
  /** Solo en ejercicios cambiados: id del original en la rutina y su nombre. */
  slot?: string; origName?: string;
}
export interface Block extends Partial<Item> { biserie?: boolean; label?: string; items?: Item[] }
export interface Day { day: string; title: string; sub: string; warmup: string; cooldown: string; blocks: Block[] }

export const routineData: Day[] = [
  {
    day: "D1", title: "Empuje I",
    sub: "Pecho sup, Hombro, Tríceps (~38 min)",
    warmup: "Calentamiento: Bird-Dog 2×8/lado (3s pausa) + 1 serie suave",
    cooldown: "Cierre (1m): Colgarse en barra 30s (descomprime L5-S1) + Estirar pecho.",
    blocks: [
      { id: "d1_1", num: "1", name: "Press inclinado mancuernas", ref: "Pecho · Press inclinado con mancuernas", sets: "4 × 8-10", rest: 90, tip: "Pies firmes; apoya manc. en muslos al bajar" },
      { id: "d1_2", num: "2", name: "Press sentado mancuernas", ref: "Hombros · Press con mancuernas sentado", sets: "3 × 8-10", rest: 90, tip: "Respaldo a 80° (no 90°), lumbar pegada" },
      { biserie: true, items: [
        { id: "d1_3a", num: "3A", name: "Elevaciones laterales sentado", ref: "Hombros · Elevaciones laterales con mancuernas (sentado)", sets: "3 × 12-15", rest: 0, tip: "Sentado en el mismo banco sin impulso" },
        { id: "d1_3b", num: "3B", name: "Ext. codos sentado (1 manc. a 2 manos)", ref: "Tríceps · Extensión sobre la cabeza con una mancuerna a dos manos", sets: "3 × 12", rest: 60, tip: "Abdomen firme, no arquear cintura" }
      ]},
      { id: "d1_4", num: "4", name: "Dippings bancos o Fondos asist.", ref: "Tríceps · Fondos entre dos bancos / fondos en paralelas asistidos", sets: "3 × 10-12", rest: 60, bw: true, tip: "Torso vertical, descenso controlado" }
    ]
  },
  {
    day: "D2", title: "Pierna Anterior",
    sub: "Cuádriceps, Aductores, Gemelos (~35 min)",
    warmup: "Calentamiento: Bird-Dog 2×8/lado + 1 serie prensa suave",
    cooldown: "Cierre (1m): Descompresión colgado 30s + Cuádriceps de pie sin arquear.",
    blocks: [
      { id: "d2_1", num: "1", name: "Prensa (Pies al centro)", ref: "Piernas · Prensa de piernas inclinada", sets: "3 × 10-12", rest: 90, tip: "Baja máx a 90°; sacro 100% pegado al respaldo" },
      { biserie: true, items: [
        { id: "d2_2a", num: "2A", name: "Prensa (Pies juntos)", ref: "Piernas · Prensa de piernas (variante: pies juntos)", sets: "2 × 10-12", rest: 0, tip: "Sin salir de la máquina, junta pies" },
        { id: "d2_2b", num: "2B", name: "Gemelos en la misma prensa", ref: "Piernas · Elevación de talones en prensa", sets: "3 × 15-20", rest: 75, tip: "Cero carga axial en hombros/columna" }
      ]},
      { biserie: true, items: [
        { id: "d2_3a", num: "3A", name: "Extensión de rodillas máquina", ref: "Piernas · Extensión de piernas en máquina (cuádriceps)", sets: "3 × 12-15", rest: 0, tip: "Sujétate fuerte de los agarres laterales" },
        { id: "d2_3b", num: "3B", name: "Aductores en máquina", ref: "Piernas · Aductores en máquina", sets: "3 × 12-15", rest: 60, tip: "Pelvis neutra pegada al respaldo" }
      ]}
    ]
  },
  {
    day: "D3", title: "Tirón I",
    sub: "Dorsales, Hombro post, Bíceps (~38 min)",
    warmup: "Calentamiento: Bird-Dog 2×8/lado + 1 serie polea suave",
    cooldown: "Cierre (1m): Dejarse colgar en barra 30s relajando cadera.",
    blocks: [
      { id: "d3_1", num: "1", name: "Tracción asistida (Dominadas)", ref: "Espalda · Dominadas en barra (con asistencia)", sets: "4 × 8-10", rest: 90, tip: "Descomprime L5-S1 por tracción; core firme" },
      { id: "d3_2", num: "2", name: "Remo 2 manc. (Pecho apoyado)", ref: "Espalda · Remo con mancuernas, pecho apoyado en banco inclinado", sets: "3 × 10-12", rest: 75, tip: "Boca abajo en banco a 45°; cero carga lumbar" },
      { biserie: true, items: [
        { id: "d3_3a", num: "3A", name: "Deltoides posterior máquina", ref: "Hombros · Elevación posterior en máquina (pec-deck inverso)", sets: "3 × 12-15", rest: 0, tip: "Pecho apoyado contra el cojín" },
        { id: "d3_3b", num: "3B", name: "Curl con barra de pie", ref: "Brazos · Curl de bíceps con barra de pie", sets: "3 × 10", rest: 60, tip: "Glúteos y espalda apoyados en pared" }
      ]},
      { id: "d3_4", num: "4", name: "Bíceps en banco Scott", ref: "Brazos · Curl en banco Scott (predicador)", sets: "3 × 12", rest: 60, tip: "Ajusta asiento para no encorvar lumbar" }
    ]
  },
  {
    day: "D4", title: "Cadena Posterior",
    sub: "Isquiotibiales, Glúteos, Gemelos (~35 min)",
    warmup: "Calentamiento: Bird-Dog 2×8/lado + 1 serie puente glúteo",
    cooldown: "Cierre: Estira isquios ACOSTADO boca arriba (sacro en colchoneta).",
    blocks: [
      { id: "d4_1", num: "1", name: "Curl femoral sentado", ref: "Piernas · Curl de piernas sentado en máquina", sets: "4 × 10-12", rest: 75, tip: "Cojín firme; no des tirones con la espalda" },
      { biserie: true, items: [
        { id: "d4_2a", num: "2A", name: "Curl femoral acostado", ref: "Piernas · Curl de piernas tumbado", sets: "3 × 10-12", rest: 0, tip: "Aprieta glúteo contra el banco al subir" },
        { id: "d4_2b", num: "2B", name: "Puente de glúteo en suelo", ref: "Glúteos · Elevación de pelvis (puente de glúteos)", sets: "4 × 12-15", rest: 60, bw: true, tip: "Sube hasta alinear rodilla-cadera sin arquear" }
      ]},
      { biserie: true, items: [
        { id: "d4_3a", num: "3A", name: "Abducción de cadera máquina", ref: "Glúteos · Abducción de cadera en máquina", sets: "3 × 15", rest: 0, tip: "Espalda pegada al respaldo (no te inclines)" },
        { id: "d4_3b", num: "3B", name: "Gemelos sentado en máquina", ref: "Piernas · Elevación de talones sentado (sóleo)", sets: "3 × 15-20", rest: 60, tip: "Carga va a las rodillas, columna libre" }
      ]}
    ]
  },
  {
    day: "D5", title: "Empuje II",
    sub: "Pecho plano, Hombro lat, Tríceps (~38 min)",
    warmup: "Calentamiento: Bird-Dog 2×8/lado + 1 serie suave",
    cooldown: "Cierre (1m): Descompresión en barra 30s + Estirar pectoral.",
    blocks: [
      { id: "d5_1", num: "1", name: "Press plano con mancuernas", ref: "Pecho · Press en banco plano con mancuernas", sets: "4 × 8-10", rest: 90, tip: "Apoya pies en banco/steps si sientes tensión" },
      { id: "d5_2", num: "2", name: "Fondos en paralelas", ref: "Pecho/Tríceps · Fondos en paralelas", sets: "3 × 10-12", rest: 90, bw: true, tip: "Abdomen duro; evita arquear piernas atrás" },
      { biserie: true, items: [
        { id: "d5_3a", num: "3A", name: "Aperturas en banco plano", ref: "Pecho · Aperturas con mancuernas en banco plano", sets: "3 × 12-15", rest: 0, tip: "Controla bajada hasta línea del torso" },
        { id: "d5_3b", num: "3B", name: "Elevaciones laterales sentado", ref: "Hombros · Elevaciones laterales con mancuernas (sentado)", sets: "3 × 12-15", rest: 60, tip: "Sentado en el mismo banco" }
      ]},
      { biserie: true, items: [
        { id: "d5_4a", num: "4A", name: "Tríceps en polea alta", ref: "Tríceps · Extensión de brazos en polea alta", sets: "3 × 12", rest: 0, tip: "Rodillas semi-flexionadas, core firme" },
        { id: "d5_4b", num: "4B", name: "Tríceps polea sobre cabeza", ref: "Tríceps · Extensión sobre la cabeza en polea", sets: "2 × 12", rest: 60, tip: "De espaldas, pon un pie adelante (tijera)" }
      ]}
    ]
  },
  {
    day: "D6", title: "Tirón II + Core McGill",
    sub: "Espalda alta, Antebrazo, Estabilidad L5-S1 (~32 min)",
    warmup: "Calentamiento: Bird-Dog 2×8/lado antes de tocar pesas",
    cooldown: "Cierre (1m): Descompresión pasiva agarrado de poste/barra.",
    blocks: [
      { id: "d6_1", num: "1", name: "Polea al pecho", ref: "Espalda · Jalón al pecho en polea alta", sets: "4 × 10-12", rest: 90, tip: "Torso fijo a 15° sin columpiar cintura" },
      { biserie: true, items: [
        { id: "d6_2a", num: "2A", name: "Remo al cuello (Agarre ancho)", ref: "Hombros/Trapecio · Remo vertical (al mentón), agarre ancho", sets: "3 × 12-15", rest: 0, tip: "Glúteos contraídos para fijar pelvis" },
        { id: "d6_2b", num: "2B", name: "Encogimiento de hombros", ref: "Trapecio · Encogimientos de hombros", sets: "3 × 12-15", rest: 60, tip: "Peso moderado con pausa 2s arriba" }
      ]},
      { id: "d6_3", num: "3", name: "Curl barra en pronación", ref: "Brazos · Curl invertido con barra (agarre pronado)", sets: "3 × 10", rest: 60, tip: "Espalda apoyada contra la pared" },
      { biserie: true, label: "Circuito Core en Piso (3 vueltas)", items: [
        { id: "d6_4a", num: "4A", name: "Bird-Dog + Dead Bug", ref: "Core · Sin equivalente exacto en el libro (estabilización lumbar)", sets: "3 × 10/l + 8/l", rest: 0, bw: true, tip: "En Dead Bug aplasta la colchoneta con la lumbar" },
        { id: "d6_4b", num: "4B", name: "Plancha lateral (con rodilla)", ref: "Abdominales · Plancha lateral", sets: "3 × 25s/lado", rest: 45, bw: true, tip: "Protege el disco fortaleciendo cuadrado lumbar" }
      ]}
    ]
  },
  {
    day: "D7", title: "Descanso Activo",
    sub: "Descompresión e Hidratación de Disco (20-30 min)",
    warmup: "Microgravedad acuática para nutrir el segmento L5-S1",
    cooldown: "Sin series ni repeticiones. Ritmo conversacional.",
    blocks: [
      { id: "d7_1", num: "1", name: "Caminata acuática o Nado suave", sets: "20-30 min", rest: 0, bw: true, simple: true, tip: "Nadar SOLO Crol o Espalda (rolido completo)" },
      { id: "d7_2", num: "", name: "Evitar estilo Pecho o Mariposa", sets: "Precaución", rest: 0, bw: true, noTrack: true, tip: "Hiperextienden e irritan L5-S1 al sacar cabeza" }
    ]
  }
];

/** Ejercicios del día tal como se entrenan hoy (con los cambios por ejercicios de la biblioteca aplicados). */
export const itemsOfDay = (d: Day): Item[] => d.blocks.flatMap(b => (b.biserie ? b.items! : [b as Item])).map(resolveItem);
/** Ejercicios originales del día, sin cambios. */
export const baseItemsOfDay = (d: Day): Item[] => d.blocks.flatMap(b => (b.biserie ? b.items! : [b as Item]));
export function totalSets(item: Item): number {
  if (item.noTrack) return 0;
  const m = String(item.sets).match(/^(\d+)\s*×/);
  return m ? parseInt(m[1], 10) : 1;
}
/**
 * Busca un ejercicio de la rutina por id. Acepta ids de ejercicios cambiados («d1_1~Leverage_Chest_Press»),
 * aunque ese cambio ya no esté activo, para que el historial y la progresión sigan funcionando.
 */
export function findItem(id: string) {
  const slot = slotOf(id);
  for (let di = 0; di < routineData.length; di++) {
    const orig = baseItemsOfDay(routineData[di]).find(i => i.id === slot);
    if (!orig) continue;
    let item = orig;
    if (id !== slot) {
      const cur = resolveItem(orig), ex = exerciseForRoutine(id);
      if (cur.id === id) item = cur; else if (ex) item = swappedItem(orig, ex); else return null;
    }
    return { item, day: routineData[di], dayIdx: di };
  }
  return null;
}

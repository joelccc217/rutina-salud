/**
 * Biblioteca de ejercicios compatibles con la protección de L5-S1.
 * Fotos e ids: free-exercise-db (github.com/yuhonas/free-exercise-db), publicado bajo Unlicense (dominio público).
 * Textos en español escritos para esta app. Las fotos están en /ex-img/<id>-0.webp y -1.webp (inicio y final).
 */
export type Group = 'Pecho' | 'Espalda' | 'Hombros' | 'Brazos' | 'Piernas' | 'Glúteos' | 'Core';
export interface Exercise {
  id: string;            // id en free-exercise-db
  name: string;
  group: Group;
  equip: string;
  steps: string[];
  safety: string;        // cómo hacerlo sin cargar la zona lumbar
  pattern: Pattern;      // patrón de movimiento: define los equivalentes al cambiar un ejercicio de la rutina
  bw?: boolean;          // peso corporal (se registra lastre o asistencia)
  routine?: string[];    // ids de la rutina que usan este ejercicio
}

export type Pattern =
  | 'press-inclinado' | 'press-pecho' | 'aperturas' | 'fondos' | 'jalon' | 'remo' | 'press-hombro' | 'lateral' | 'deltoide-post'
  | 'remo-menton' | 'trapecio' | 'triceps' | 'triceps-cabeza' | 'curl' | 'curl-scott' | 'curl-inv' | 'prensa' | 'cuadriceps'
  | 'gemelos' | 'aductores' | 'abductores' | 'femoral' | 'puente' | 'core' | 'cardio';

/** Patrones parecidos (mismo músculo principal, otro ángulo): se sugieren después de los equivalentes directos. */
export const RELATED: Partial<Record<Pattern, Pattern[]>> = {
  'press-inclinado': ['press-pecho'], 'press-pecho': ['press-inclinado', 'fondos'], 'aperturas': ['press-pecho', 'press-inclinado'],
  'fondos': ['press-pecho', 'triceps'], 'jalon': ['remo'], 'remo': ['jalon'], 'press-hombro': ['lateral'], 'lateral': ['remo-menton', 'press-hombro'],
  'deltoide-post': ['remo'], 'remo-menton': ['lateral', 'trapecio'], 'trapecio': ['remo-menton'], 'triceps': ['triceps-cabeza', 'fondos'],
  'triceps-cabeza': ['triceps'], 'curl': ['curl-scott', 'curl-inv'], 'curl-scott': ['curl'], 'curl-inv': ['curl'], 'prensa': ['cuadriceps'],
  'cuadriceps': ['prensa'], 'femoral': ['puente'], 'puente': ['femoral', 'abductores'], 'abductores': ['puente'],
};

export const GROUPS: Group[] = ['Pecho', 'Espalda', 'Hombros', 'Brazos', 'Piernas', 'Glúteos', 'Core'];

export const EXERCISES: Exercise[] = [
  // ---------- Pecho ----------
  { id: 'Incline_Dumbbell_Press', pattern: 'press-inclinado', name: 'Press inclinado con mancuernas', group: 'Pecho', equip: 'Mancuernas y banco', routine: ['d1_1'],
    steps: ['Banco a 30–45°, mancuernas apoyadas en los muslos.', 'Lleva las mancuernas a la altura del pecho alto con los codos a unos 45° del torso.', 'Empuja hacia arriba hasta casi extender los brazos y baja en 2–3 s.'],
    safety: 'Pies firmes en el piso y glúteos pegados al banco. Al terminar, baja las mancuernas a los muslos antes de sentarte.' },
  { id: 'Dumbbell_Bench_Press', pattern: 'press-pecho', name: 'Press plano con mancuernas', group: 'Pecho', equip: 'Mancuernas y banco', routine: ['d5_1'],
    steps: ['Acuéstate con las mancuernas a los lados del pecho.', 'Empuja hacia arriba juntándolas ligeramente arriba.', 'Baja controlado hasta sentir estiramiento en el pecho.'],
    safety: 'Si al empujar se te arquea la cintura, sube los pies al banco o a un step.' },
  { id: 'Dumbbell_Flyes', pattern: 'aperturas', name: 'Aperturas en banco plano', group: 'Pecho', equip: 'Mancuernas y banco', routine: ['d5_3a'],
    steps: ['Brazos arriba con codos ligeramente flexionados.', 'Abre en arco hasta que los codos lleguen a la línea del torso.', 'Cierra apretando el pecho, sin chocar las mancuernas.'],
    safety: 'Peso moderado: no bajes más allá de la línea del torso para no arquear la espalda.' },
  { id: 'Incline_Dumbbell_Flyes', pattern: 'aperturas', name: 'Aperturas inclinadas', group: 'Pecho', equip: 'Mancuernas y banco',
    steps: ['Banco a 30°, brazos arriba con codos semiflexionados.', 'Abre en arco hasta la línea del torso.', 'Cierra apretando el pecho alto.'],
    safety: 'Espalda completa apoyada en el respaldo durante todo el recorrido.' },
  { id: 'Dips_-_Chest_Version', pattern: 'fondos', bw: true, name: 'Fondos en paralelas (pecho)', group: 'Pecho', equip: 'Paralelas', routine: ['d5_2'],
    steps: ['Sujétate en las paralelas con brazos extendidos.', 'Inclina ligeramente el torso y baja hasta que los hombros queden a la altura de los codos.', 'Empuja hasta extender los brazos.'],
    safety: 'Abdomen firme y piernas bajo el cuerpo; no las lleves atrás arqueando la cintura. Usa asistencia si hace falta.' },
  { id: 'Leverage_Chest_Press', pattern: 'press-pecho', name: 'Press de pecho en máquina', group: 'Pecho', equip: 'Máquina',
    steps: ['Ajusta el asiento para que las manijas queden a la altura del pecho medio.', 'Empuja hasta casi extender los brazos.', 'Regresa lento sin que las placas choquen.'],
    safety: 'Alternativa muy segura: espalda totalmente apoyada en el respaldo.' },
  { id: 'Leverage_Incline_Chest_Press', pattern: 'press-inclinado', name: 'Press inclinado en máquina', group: 'Pecho', equip: 'Máquina',
    steps: ['Ajusta el asiento para que las manijas queden a la altura del pecho alto.', 'Empuja hacia arriba y adelante hasta casi extender los brazos.', 'Regresa en 2–3 s sin que las placas choquen.'],
    safety: 'Espalda y glúteos pegados al respaldo, sin despegar la cintura al empujar. Sube el peso de a poco: la máquina permite cargas altas con la columna apoyada.' },
  { id: 'Machine_Bench_Press', pattern: 'press-pecho', name: 'Press plano en máquina', group: 'Pecho', equip: 'Máquina',
    steps: ['Siéntate con las manijas a la altura del pecho medio.', 'Empuja hasta casi extender los brazos.', 'Regresa lento.'],
    safety: 'Respaldo completo: no hay que estabilizar con la espalda como con mancuernas.' },
  { id: 'Butterfly', pattern: 'aperturas', name: 'Aperturas en máquina (pec-deck)', group: 'Pecho', equip: 'Máquina',
    steps: ['Siéntate con la espalda pegada al respaldo y brazos abiertos en los cojines o manijas.', 'Junta los brazos al frente apretando el pecho.', 'Abre controlado hasta sentir estiramiento.'],
    safety: 'Columna apoyada y sin carga: buena opción si un día molesta la zona lumbar.' },

  // ---------- Espalda ----------
  { id: 'Band_Assisted_Pull-Up', pattern: 'jalon', name: 'Dominadas asistidas', group: 'Espalda', equip: 'Barra y banda o máquina asistida', routine: ['d3_1'],
    steps: ['Cuélgate con agarre algo más ancho que los hombros, con la banda bajo las rodillas o los pies.', 'Lleva el pecho hacia la barra bajando los codos.', 'Baja controlado hasta casi extender los brazos.'],
    safety: 'El colgarse descomprime L5-S1. Mantén el core firme y evita balancear las piernas.' },
  { id: 'Dumbbell_Incline_Row', pattern: 'remo', name: 'Remo con pecho apoyado (banco inclinado)', group: 'Espalda', equip: 'Mancuernas y banco', routine: ['d3_2'],
    steps: ['Acuéstate boca abajo en un banco a 30–45° con una mancuerna en cada mano.', 'Rema llevando los codos hacia la cadera.', 'Baja hasta extender los brazos.'],
    safety: 'El pecho apoyado elimina la carga lumbar; mejor que el remo inclinado de pie.' },
  { id: 'Wide-Grip_Lat_Pulldown', pattern: 'jalon', name: 'Jalón al pecho', group: 'Espalda', equip: 'Polea alta', routine: ['d6_1'],
    steps: ['Siéntate con los muslos bajo los rodillos y agarre ancho.', 'Tira de la barra hacia el pecho alto bajando los codos.', 'Sube controlado hasta estirar los dorsales.'],
    safety: 'Torso fijo, ligeramente inclinado (unos 15°); no balancees la cintura para mover más peso.' },
  { id: 'Close-Grip_Front_Lat_Pulldown', pattern: 'jalon', name: 'Jalón agarre cerrado', group: 'Espalda', equip: 'Polea alta',
    steps: ['Agarre cerrado o con triángulo, muslos fijos.', 'Lleva la barra al pecho con los codos pegados al cuerpo.', 'Sube lento.'],
    safety: 'Igual que el jalón: torso quieto, sin impulso.' },
  { id: 'Leverage_Iso_Row', pattern: 'remo', name: 'Remo en máquina con pecho apoyado', group: 'Espalda', equip: 'Máquina',
    steps: ['Apoya el pecho en el cojín y toma las manijas.', 'Rema llevando los codos atrás y juntando las escápulas.', 'Regresa controlado.'],
    safety: 'El cojín evita la carga lumbar. Buena alternativa al remo con mancuernas.' },
  { id: 'Leverage_High_Row', pattern: 'remo', name: 'Remo alto en máquina', group: 'Espalda', equip: 'Máquina',
    steps: ['Siéntate con el pecho contra el cojín y toma las manijas altas.', 'Tira hacia abajo y atrás llevando los codos a los costados.', 'Regresa controlado.'],
    safety: 'Pecho apoyado y muslos fijos: la zona lumbar no trabaja.' },
  { id: 'Lying_T-Bar_Row', pattern: 'remo', name: 'Remo T en banco (pecho apoyado)', group: 'Espalda', equip: 'Máquina',
    steps: ['Acuéstate boca abajo en el banco de la máquina.', 'Rema hacia el abdomen.', 'Baja hasta estirar los brazos.'],
    safety: 'Úsalo solo con el pecho apoyado; nunca el remo T de pie inclinado.' },
  { id: 'Seated_Cable_Rows', pattern: 'remo', name: 'Remo sentado en polea', group: 'Espalda', equip: 'Polea baja',
    steps: ['Siéntate con rodillas algo flexionadas y torso vertical.', 'Rema hacia el abdomen sacando el pecho.', 'Estira los brazos sin inclinar el torso adelante.'],
    safety: 'Con cuidado: el torso no se mueve. Si te inclinas para alcanzar el agarre, baja el peso.' },

  // ---------- Hombros ----------
  { id: 'Seated_Dumbbell_Press', pattern: 'press-hombro', name: 'Press sentado con mancuernas', group: 'Hombros', equip: 'Mancuernas y banco', routine: ['d1_2'],
    steps: ['Respaldo a unos 80°, mancuernas a la altura de los hombros.', 'Empuja hacia arriba sin bloquear los codos.', 'Baja hasta la altura de las orejas.'],
    safety: 'Respaldo a 80° (no 90°) y la zona lumbar pegada; no arquees para empujar.' },
  { id: 'Machine_Shoulder_Military_Press', pattern: 'press-hombro', name: 'Press de hombro en máquina', group: 'Hombros', equip: 'Máquina',
    steps: ['Ajusta el asiento para que las manijas queden a la altura de los hombros.', 'Empuja hacia arriba.', 'Baja controlado.'],
    safety: 'Alternativa con respaldo fijo; evita el press militar de pie con barra.' },
  { id: 'Leverage_Shoulder_Press', pattern: 'press-hombro', name: 'Press de hombro en máquina (palanca)', group: 'Hombros', equip: 'Máquina',
    steps: ['Ajusta el asiento con las manijas a la altura de los hombros.', 'Empuja hacia arriba sin bloquear los codos.', 'Baja controlado.'],
    safety: 'Lumbar pegada al respaldo; si se arquea al empujar, baja el peso.' },
  { id: 'Seated_Side_Lateral_Raise', pattern: 'lateral', name: 'Elevaciones laterales sentado', group: 'Hombros', equip: 'Mancuernas y banco', routine: ['d1_3a', 'd5_3b'],
    steps: ['Sentado, mancuernas a los lados.', 'Eleva los brazos hacia los lados hasta la altura de los hombros con codos semiflexionados.', 'Baja en 2–3 s.'],
    safety: 'Sentado se elimina el impulso con la cintura.' },
  { id: 'Cable_Seated_Lateral_Raise', pattern: 'lateral', name: 'Elevación lateral en polea', group: 'Hombros', equip: 'Polea baja',
    steps: ['De lado a la polea, toma el agarre con la mano más lejana.', 'Eleva el brazo hasta la altura del hombro.', 'Baja lento.'],
    safety: 'Tensión constante con poco peso; mantén la pelvis quieta.' },
  { id: 'Reverse_Machine_Flyes', pattern: 'deltoide-post', name: 'Deltoides posterior en máquina', group: 'Hombros', equip: 'Máquina (pec-deck inverso)', routine: ['d3_3a'],
    steps: ['Siéntate de frente al respaldo con el pecho apoyado.', 'Abre los brazos hacia atrás con codos semiflexionados.', 'Regresa lento.'],
    safety: 'Pecho apoyado contra el cojín: cero carga lumbar.' },
  { id: 'Dumbbell_Lying_Rear_Lateral_Raise', pattern: 'deltoide-post', name: 'Deltoides posterior con pecho apoyado', group: 'Hombros', equip: 'Mancuernas y banco',
    steps: ['Boca abajo en un banco inclinado, mancuernas colgando.', 'Abre los brazos hacia los lados con codos semiflexionados.', 'Baja lento.'],
    safety: 'El banco sostiene el torso: no hay que inclinarse de pie.' },
  { id: 'Face_Pull', pattern: 'deltoide-post', name: 'Face pull en polea', group: 'Hombros', equip: 'Polea con cuerda',
    steps: ['Polea a la altura de la cara, agarre con cuerda.', 'Tira hacia la cara separando las manos y llevando los codos altos.', 'Regresa controlado.'],
    safety: 'Pie adelante (postura en tijera) y abdomen firme; poco peso.' },
  { id: 'Upright_Barbell_Row', pattern: 'remo-menton', name: 'Remo al mentón agarre ancho', group: 'Hombros', equip: 'Barra', routine: ['d6_2a'],
    steps: ['De pie, barra con agarre más ancho que los hombros.', 'Sube la barra pegada al cuerpo hasta el pecho bajo, codos arriba.', 'Baja controlado.'],
    safety: 'Glúteos contraídos para fijar la pelvis. Con agarre ancho cuidas también el hombro.' },
  { id: 'Dumbbell_Shrug', pattern: 'trapecio', name: 'Encogimientos de hombros', group: 'Hombros', equip: 'Mancuernas', routine: ['d6_2b'],
    steps: ['De pie con mancuernas a los lados.', 'Sube los hombros hacia las orejas y pausa 2 s.', 'Baja lento.'],
    safety: 'Peso moderado. Si molesta la lumbar, hazlo sentado o con el pecho apoyado en un banco inclinado.' },

  // ---------- Brazos ----------
  { id: 'Standing_Dumbbell_Triceps_Extension', pattern: 'triceps-cabeza', name: 'Extensión de tríceps sobre la cabeza (1 mancuerna)', group: 'Brazos', equip: 'Mancuerna', routine: ['d1_3b'],
    steps: ['Sentado, sujeta una mancuerna con ambas manos sobre la cabeza.', 'Baja detrás de la cabeza flexionando los codos.', 'Extiende los brazos sin abrir los codos.'],
    safety: 'Hazlo sentado con respaldo y abdomen firme; no arquees la cintura.' },
  { id: 'Bench_Dips', pattern: 'fondos', bw: true, name: 'Fondos entre bancos', group: 'Brazos', equip: 'Banco', routine: ['d1_4'],
    steps: ['Manos en el borde de un banco detrás de ti, piernas al frente.', 'Baja flexionando los codos hasta unos 90°.', 'Empuja hasta extender.'],
    safety: 'Torso vertical y descenso controlado. Rodillas flexionadas para hacerlo más fácil.' },
  { id: 'Triceps_Pushdown', pattern: 'triceps', name: 'Tríceps en polea alta', group: 'Brazos', equip: 'Polea alta', routine: ['d5_4a'],
    steps: ['Codos pegados al cuerpo, barra a la altura del pecho.', 'Extiende los brazos hacia abajo.', 'Sube hasta 90° sin mover los codos.'],
    safety: 'Rodillas semiflexionadas y core firme; no te inclines sobre la barra.' },
  { id: 'Triceps_Overhead_Extension_with_Rope', pattern: 'triceps-cabeza', name: 'Tríceps en polea sobre la cabeza', group: 'Brazos', equip: 'Polea con cuerda', routine: ['d5_4b'],
    steps: ['De espaldas a la polea, cuerda detrás de la cabeza.', 'Extiende los brazos hacia adelante y arriba.', 'Regresa controlado.'],
    safety: 'Un pie adelante (tijera) para no arquear la espalda.' },
  { id: 'Seated_Triceps_Press', pattern: 'triceps-cabeza', name: 'Extensión de tríceps sentado con respaldo', group: 'Brazos', equip: 'Mancuerna y banco',
    steps: ['Sentado en banco con respaldo, mancuerna sobre la cabeza con ambas manos.', 'Baja detrás de la cabeza.', 'Extiende sin abrir los codos.'],
    safety: 'Espalda apoyada en el respaldo y abdomen firme.' },
  { id: 'Machine_Triceps_Extension', pattern: 'triceps', name: 'Extensión de tríceps en máquina', group: 'Brazos', equip: 'Máquina',
    steps: ['Ajusta el asiento con los codos sobre el cojín.', 'Extiende los brazos.', 'Regresa lento.'],
    safety: 'Alternativa sentada y apoyada.' },
  { id: 'Barbell_Curl', pattern: 'curl', name: 'Curl con barra de pie', group: 'Brazos', equip: 'Barra', routine: ['d3_3b'],
    steps: ['De pie, barra con agarre a la anchura de los hombros.', 'Sube la barra flexionando los codos sin moverlos.', 'Baja en 2–3 s.'],
    safety: 'Glúteos y espalda apoyados en la pared para no balancearte.' },
  { id: 'Preacher_Curl', pattern: 'curl-scott', name: 'Curl en banco Scott', group: 'Brazos', equip: 'Banco Scott y barra', routine: ['d3_4'],
    steps: ['Brazos apoyados sobre el cojín.', 'Sube la barra flexionando los codos.', 'Baja sin extender del todo de golpe.'],
    safety: 'Ajusta el asiento para no encorvar la zona lumbar.' },
  { id: 'Reverse_Barbell_Curl', pattern: 'curl-inv', name: 'Curl invertido con barra', group: 'Brazos', equip: 'Barra', routine: ['d6_3'],
    steps: ['Agarre por encima (palmas hacia abajo).', 'Sube la barra flexionando los codos.', 'Baja controlado.'],
    safety: 'Espalda apoyada en la pared.' },
  { id: 'Hammer_Curls', pattern: 'curl-inv', name: 'Curl martillo', group: 'Brazos', equip: 'Mancuernas',
    steps: ['Mancuernas con palmas mirándose.', 'Sube alternando o a la vez.', 'Baja lento.'],
    safety: 'Puedes hacerlo sentado con respaldo.' },
  { id: 'Seated_Dumbbell_Curl', pattern: 'curl', name: 'Curl con mancuernas sentado', group: 'Brazos', equip: 'Mancuernas y banco',
    steps: ['Sentado con respaldo, mancuernas a los lados.', 'Sube girando las palmas hacia arriba.', 'Baja lento.'],
    safety: 'Sentado y apoyado se elimina el balanceo de la cintura.' },
  { id: 'Machine_Bicep_Curl', pattern: 'curl', name: 'Curl de bíceps en máquina', group: 'Brazos', equip: 'Máquina',
    steps: ['Ajusta el asiento con los brazos sobre el cojín.', 'Flexiona los codos.', 'Regresa controlado.'],
    safety: 'Sentado y apoyado.' },
  { id: 'Machine_Preacher_Curls', pattern: 'curl-scott', name: 'Curl Scott en máquina', group: 'Brazos', equip: 'Máquina',
    steps: ['Brazos sobre el cojín.', 'Flexiona los codos.', 'Regresa controlado.'],
    safety: 'Sentado y apoyado.' },

  // ---------- Piernas ----------
  { id: 'Leg_Press', pattern: 'prensa', name: 'Prensa de piernas', group: 'Piernas', equip: 'Máquina', routine: ['d2_1'],
    steps: ['Pies al centro de la plataforma, a la anchura de la cadera.', 'Baja hasta que las rodillas lleguen a unos 90°.', 'Empuja sin bloquear las rodillas.'],
    safety: 'No bajes de 90°: si el sacro se despega del respaldo, la pelvis rota y carga L5-S1.' },
  { id: 'Narrow_Stance_Leg_Press', pattern: 'prensa', name: 'Prensa con pies juntos', group: 'Piernas', equip: 'Máquina', routine: ['d2_2a'],
    steps: ['Pies juntos al centro de la plataforma.', 'Baja controlado hasta unos 90°.', 'Empuja con los talones.'],
    safety: 'Mismo cuidado: sacro siempre pegado al respaldo.' },
  { id: 'Calf_Press_On_The_Leg_Press_Machine', pattern: 'gemelos', name: 'Gemelos en prensa', group: 'Piernas', equip: 'Máquina de prensa', routine: ['d2_2b'],
    steps: ['Apoya solo la punta de los pies en el borde de la plataforma.', 'Empuja con las puntas extendiendo los tobillos.', 'Baja estirando los gemelos.'],
    safety: 'Cero carga axial en la columna, a diferencia de los gemelos de pie con peso en los hombros.' },
  { id: 'Leg_Extensions', pattern: 'cuadriceps', name: 'Extensión de rodillas en máquina', group: 'Piernas', equip: 'Máquina', routine: ['d2_3a'],
    steps: ['Rodilla alineada con el eje de la máquina.', 'Extiende las piernas.', 'Baja en 2–3 s.'],
    safety: 'Sujétate fuerte de los agarres laterales para no despegar la cadera.' },
  { id: 'Thigh_Adductor', pattern: 'aductores', name: 'Aductores en máquina', group: 'Piernas', equip: 'Máquina', routine: ['d2_3b'],
    steps: ['Siéntate con las piernas abiertas en los cojines.', 'Cierra las piernas.', 'Abre controlado.'],
    safety: 'Pelvis neutra y espalda pegada al respaldo.' },
  { id: 'Seated_Leg_Curl', pattern: 'femoral', name: 'Curl femoral sentado', group: 'Piernas', equip: 'Máquina', routine: ['d4_1'],
    steps: ['Ajusta el cojín sobre los muslos.', 'Flexiona las rodillas llevando los talones abajo.', 'Regresa lento.'],
    safety: 'Cojín firme sobre los muslos; no des tirones con la espalda.' },
  { id: 'Lying_Leg_Curls', pattern: 'femoral', name: 'Curl femoral acostado', group: 'Piernas', equip: 'Máquina', routine: ['d4_2a'],
    steps: ['Boca abajo con el rodillo sobre los tobillos.', 'Flexiona las rodillas.', 'Baja controlado.'],
    safety: 'Aprieta el glúteo contra el banco para que la cadera no se levante.' },
  { id: 'Seated_Calf_Raise', pattern: 'gemelos', name: 'Gemelos sentado (sóleo)', group: 'Piernas', equip: 'Máquina', routine: ['d4_3b'],
    steps: ['Rodillas bajo el cojín, puntas en la plataforma.', 'Sube los talones.', 'Baja estirando.'],
    safety: 'La carga va a las rodillas, no a la columna.' },
  { id: 'Walking_Treadmill', pattern: 'cardio', bw: true, name: 'Caminata en cinta', group: 'Piernas', equip: 'Cinta',
    steps: ['Ritmo en el que puedas conversar.', 'Pasos cortos y postura erguida.', '20–40 min.'],
    safety: 'Caminar es de lo mejor para el disco; evita la inclinación muy alta si molesta.' },

  // ---------- Glúteos ----------
  { id: 'Butt_Lift_Bridge', pattern: 'puente', bw: true, name: 'Puente de glúteo en el suelo', group: 'Glúteos', equip: 'Peso corporal', routine: ['d4_2b'],
    steps: ['Boca arriba, rodillas flexionadas y pies apoyados.', 'Sube la cadera apretando glúteos hasta alinear rodilla, cadera y hombro.', 'Baja lento.'],
    safety: 'No subas de más: la cintura no se arquea, el movimiento es de la cadera.' },
  { id: 'Single_Leg_Glute_Bridge', pattern: 'puente', bw: true, name: 'Puente de glúteo a una pierna', group: 'Glúteos', equip: 'Peso corporal',
    steps: ['Igual que el puente, con una pierna extendida.', 'Sube con la pierna apoyada.', 'Baja controlado.'],
    safety: 'Progresión del puente; pelvis nivelada, sin rotar.' },
  { id: 'Thigh_Abductor', pattern: 'abductores', name: 'Abducción de cadera en máquina', group: 'Glúteos', equip: 'Máquina', routine: ['d4_3a'],
    steps: ['Siéntate con las piernas juntas en los cojines.', 'Abre las piernas.', 'Cierra controlado.'],
    safety: 'Espalda pegada al respaldo; no te inclines adelante.' },

  // ---------- Core ----------
  { id: 'Dead_Bug', pattern: 'core', bw: true, name: 'Dead bug (y bird-dog)', group: 'Core', equip: 'Colchoneta', routine: ['d6_4a'],
    steps: ['Boca arriba, brazos al techo y rodillas a 90°.', 'Extiende un brazo y la pierna contraria sin despegar la lumbar.', 'Vuelve y alterna. El bird-dog es lo mismo en cuatro apoyos (sin foto en la fuente).'],
    safety: 'Aplasta la colchoneta con la zona lumbar todo el tiempo. Estos ejercicios forman parte del “Big 3” de McGill.' },
  { id: 'Side_Bridge', pattern: 'core', bw: true, name: 'Plancha lateral', group: 'Core', equip: 'Colchoneta', routine: ['d6_4b'],
    steps: ['De lado, apoyado en el antebrazo y las rodillas (o los pies).', 'Levanta la cadera hasta alinear el cuerpo.', 'Mantén 10–25 s por lado.'],
    safety: 'Fortalece el cuadrado lumbar sin flexionar la columna.' },
  { id: 'Plank', pattern: 'core', bw: true, name: 'Plancha frontal', group: 'Core', equip: 'Colchoneta',
    steps: ['Apoyado en antebrazos y puntas de los pies.', 'Cuerpo recto de cabeza a talones.', 'Mantén 20–40 s.'],
    safety: 'No dejes caer la cadera; si se hunde, apoya las rodillas.' },
  { id: 'Pallof_Press', pattern: 'core', name: 'Pallof press (antirrotación)', group: 'Core', equip: 'Polea o banda',
    steps: ['De lado a la polea a la altura del pecho, agarre con ambas manos.', 'Empuja los brazos al frente resistiendo el giro.', 'Mantén 2 s y regresa.'],
    safety: 'Trabaja el core sin mover la columna; ideal para L5-S1.' },
];

/** Qué evitar con L5-S1 y por qué. */
export const AVOID: { name: string; why: string }[] = [
  { name: 'Peso muerto, peso muerto rumano y buenos días', why: 'Flexión de cadera con carga que pasa por la zona lumbar.' },
  { name: 'Sentadilla con barra en la espalda', why: 'Compresión axial directa sobre el disco.' },
  { name: 'Remo inclinado con barra (de pie)', why: 'Mantiene la lumbar en flexión con carga.' },
  { name: 'Abdominales, crunch y sit-up', why: 'Flexión repetida de la columna; presiona el disco hacia atrás.' },
  { name: 'Elevación de piernas colgado y giros rusos', why: 'Flexión y rotación lumbar.' },
  { name: 'Hiperextensiones', why: 'Extensión lumbar con carga.' },
  { name: 'Press militar de pie y gemelos de pie con barra', why: 'Carga axial y tendencia a arquear la espalda.' },
  { name: 'Ejercicios olímpicos, kettlebell swing y saltos', why: 'Impacto y cargas rápidas en la columna.' },
];

const BY_ROUTINE = new Map(EXERCISES.flatMap(e => (e.routine || []).map(r => [r, e] as const)));
const BY_ID = new Map(EXERCISES.map(e => [e.id, e]));
export const exerciseById = (id: string) => BY_ID.get(id) || null;
/** Ficha de un ejercicio de la rutina. Los cambiados tienen id «slot~idBiblioteca» (p. ej. d1_1~Leverage_Chest_Press). */
export const exerciseForRoutine = (routineId: string) => {
  const i = routineId.indexOf('~');
  return i > 0 ? exerciseById(routineId.slice(i + 1)) : BY_ROUTINE.get(routineId) || null;
};
/** Tipo de equipo para filtrar sugerencias. */
export function equipKind(e: Exercise): string {
  const q = e.equip.toLowerCase();
  if (q.includes('máquina') || q.includes('cinta')) return 'Máquina';
  if (q.includes('polea')) return 'Polea';
  if (q.includes('mancuerna')) return 'Mancuernas';
  if (q.startsWith('barra') || q.includes('scott')) return 'Barra';
  return 'Peso corporal';
}
export const imgUrl = (e: Exercise, n: 0 | 1) => `/ex-img/${e.id}-${n}.webp`;
export const youtubeSearch = (e: Exercise) =>
  'https://www.youtube.com/results?search_query=' + encodeURIComponent(e.name + ' técnica correcta');
/** Saca el id de un enlace de YouTube (watch, youtu.be, shorts, embed). */
export function youtubeId(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

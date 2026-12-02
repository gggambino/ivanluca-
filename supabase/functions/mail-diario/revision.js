// Revisión de entrenamientos de los últimos 15 días. Pura (sin imports): la usan la app y el mail diario.
// Este archivo está copiado igual en supabase/functions/mail-diario/revision.js: si cambiás uno, cambiá el otro.

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const GRUPOS = {
  Piernas: ['sentadilla', 'prensa', 'zancada', 'estocada', 'bulgara', 'peso muerto', 'hip thrust', 'gemelo', 'cuadricep', 'isquio', 'pierna', 'step up', 'sillon', 'goblet', 'femoral', 'gluteo', 'aductor', 'abductor'],
  'Pecho / empuje': ['press banca', 'banca', 'flexion', 'fondo', 'pecho', 'press inclinado', 'apertura', 'pec deck', 'push'],
  Hombros: ['press militar', 'hombro', 'vuelo', 'elevacion lateral', 'elevaciones laterales', 'face pull', 'arnold', 'deltoide'],
  'Espalda / tracción': ['remo', 'dominada', 'jalon', 'pull', 'espalda', 'pullover', 'serrucho', 'trapecio'],
  Brazos: ['curl', 'bicep', 'tricep', 'martillo', 'copa', 'extension de tricep', 'frances'],
  Core: ['plancha', 'abdominal', 'core', 'crunch', 'rueda', 'hollow', 'russian', 'dead bug', 'pallof', 'elevacion de piernas', 'oblicuo', 'lumbar'],
  Cardio: ['cinta', 'bici', 'running', 'correr', 'trote', 'soga', 'burpee', 'hiit', 'boxeo', 'bolsa', 'eliptico', 'escaladora', 'cardio', 'sprint', 'airbike', 'remo ergometro', 'caminata'],
  Movilidad: ['movilidad', 'estiramiento', 'elongacion', 'yoga', 'foam', 'rodillo', 'flexibilidad'],
};

// Ejercicios = líneas de la rutina que no parecen títulos de bloque
function ejercicios(texto) {
  return String(texto || '').split('\n').map((l) => l.trim()).filter(Boolean)
    .filter((l) => /^[-•*·–]|^\d+\s*[x×]|^[a-záéíóúñ]/i.test(l) && !/^\*.*\*$/.test(l) && !/:$/.test(l))
    .map((l) => norm(l).replace(/^[-•*·–\d.)\s]+/, '').replace(/\*|_/g, '').replace(/\(.*?\)/g, '').replace(/\d+\s*([x×]\s*\d+|reps?|series|seg|s|min|kg|'|")?/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 4 && !/^(entrada en calor|calentamiento|fuerza|circuito|cardio|bloque|descanso|vuelta a la calma)$/.test(l));
}

function textoDe(e) {
  if (!e) return '';
  if (e.texto != null) return e.texto;
  return (e.bloques || []).map((b) => [b.nombre, ...(b.ejercicios || []).map((x) => '- ' + x)].join('\n')).join('\n');
}

const addD = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// plan: filas de entreno_plan; entrenos: biblioteca; hasta: 'YYYY-MM-DD' (último día incluido)
export function revisarEntrenos(plan, entrenos, hasta) {
  const desde = addD(hasta, -14);
  const xs = (plan || []).filter((p) => p.fecha >= desde && p.fecha <= hasta && p.entreno_id);
  const hechos = xs.filter((p) => p.hecho).sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
  const porId = (id) => (entrenos || []).find((e) => e.id === id);
  const out = { desde, hasta, planificados: xs.length, hechos: hechos.length, rutinas: [], grupos: [], repetidos: [], alertas: [], bien: [], consejo: '' };
  if (!hechos.length) {
    out.alertas.push(xs.length ? `Planificaste ${xs.length} entrenos y no marcaste ninguno como hecho. O no entrenaste, o no lo estás registrando: cualquiera de las dos cosas hay que corregirla.` : 'No hay entrenos registrados en estos 15 días. Sin registro no hay análisis: asigná rutinas a los días y marcalas cuando las hacés.');
    return out;
  }
  // Rutinas usadas
  const cnt = {}; hechos.forEach((p) => { cnt[p.entreno_id] = (cnt[p.entreno_id] || 0) + 1; });
  out.rutinas = Object.entries(cnt).map(([id, n]) => ({ titulo: porId(id)?.titulo || 'Rutina borrada', foco: porId(id)?.foco || '', n })).sort((a, b) => b.n - a.n);
  const top = out.rutinas[0];
  if (hechos.length >= 4 && top.n / hechos.length >= 0.5) out.alertas.push(`Repetiste "${top.titulo}" ${top.n} de ${hechos.length} veces. Es más de la mitad: el cuerpo se adapta y deja de progresar. Rotala con otra rutina.`);
  else if (out.rutinas.length >= 3) out.bien.push(`Buena rotación: usaste ${out.rutinas.length} rutinas distintas.`);
  let seguidas = 0;
  for (let i = 1; i < hechos.length; i++) if (hechos[i].entreno_id === hechos[i - 1].entreno_id && hechos[i].fecha === addD(hechos[i - 1].fecha, 1)) seguidas++;
  if (seguidas) out.alertas.push(`Hiciste la misma rutina dos días seguidos ${seguidas === 1 ? 'una vez' : seguidas + ' veces'}. Esos músculos no llegan a recuperarse.`);
  // Grupos musculares (por cantidad de sesiones que los trabajan)
  const g = Object.fromEntries(Object.keys(GRUPOS).map((k) => [k, 0]));
  const ej = {};
  hechos.forEach((p) => { const e = porId(p.entreno_id); const t = norm(textoDe(e) + ' ' + (e?.titulo || '') + ' ' + (e?.foco || ''));
    // las líneas de movilidad ("movilidad de cadera y hombros") no cuentan como trabajo de fuerza de ese grupo
    const tf = t.split('\n').filter((l) => !GRUPOS.Movilidad.some((w) => l.includes(w))).join('\n');
    for (const [k, ws] of Object.entries(GRUPOS)) if (ws.some((w) => (k === 'Movilidad' ? t : tf).includes(w))) g[k]++;
    [...new Set(ejercicios(textoDe(e)))].forEach((x) => { ej[x] = (ej[x] || 0) + 1; }); });
  out.grupos = Object.entries(g).map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n);
  const nulos = out.grupos.filter((x) => !x.n).map((x) => x.k);
  const fuerza = ['Piernas', 'Pecho / empuje', 'Espalda / tracción', 'Hombros'];
  const sinFuerza = nulos.filter((k) => fuerza.includes(k));
  if (sinFuerza.length) out.alertas.push(`En 15 días no trabajaste: ${sinFuerza.join(', ')}. Es un hueco, no un detalle.`);
  if (g['Piernas'] && g['Pecho / empuje'] + g['Hombros'] > 0 && g['Piernas'] * 2 < g['Pecho / empuje'] + g['Hombros'] && hechos.length >= 4) out.alertas.push('Mucho tren superior y poca pierna. Equilibralo.');
  if (g['Pecho / empuje'] && g['Espalda / tracción'] * 2 < g['Pecho / empuje'] && hechos.length >= 4) out.alertas.push('Empujás mucho más de lo que tirás (pecho vs espalda). A la larga eso se paga en los hombros: sumá remo o dominadas.');
  if (!g['Cardio']) out.alertas.push('Cero cardio en 15 días. Aunque sea 2 sesiones cortas por semana.');
  if (!g['Movilidad']) out.alertas.push('Nada de movilidad. 10 minutos antes de entrenar te ahorran lesiones.');
  if (!g['Core']) out.alertas.push('No apareció trabajo de core.');
  // Ejercicios que se repiten en casi todas las sesiones
  out.repetidos = Object.entries(ej).map(([x, n]) => ({ x, n })).filter((r) => r.n >= 3 && r.n / hechos.length >= 0.6).sort((a, b) => b.n - a.n).slice(0, 5);
  if (out.repetidos.length) out.alertas.push(`Ejercicios que repetís en casi todas las sesiones: ${out.repetidos.map((r) => `${r.x} (${r.n})`).join(', ')}. Cambiá la variante o el estímulo (otra máquina, otro rango de reps).`);
  // Frecuencia
  if (xs.length && hechos.length / xs.length < 0.7) out.alertas.push(`Cumpliste ${hechos.length} de ${xs.length} entrenos planificados (${Math.round((hechos.length / xs.length) * 100)}%). El problema no es la rutina, es la constancia.`);
  else if (xs.length) out.bien.push(`Constancia: ${hechos.length} de ${xs.length} entrenos planificados.`);
  if (hechos.length < 5) out.alertas.push(`${hechos.length} ${hechos.length === 1 ? 'entreno' : 'entrenos'} en 15 días es poco para progresar. Apuntá a 3 o 4 por semana.`);
  const cubiertos = out.grupos.filter((x) => x.n).length;
  if (cubiertos >= 6 && hechos.length >= 4) out.bien.push(`Trabajaste ${cubiertos} de ${out.grupos.length} áreas: el plan está bastante completo.`);
  out.consejo = out.alertas.length ? 'Para la próxima quincena: ' + [sinFuerza[0] ? `metele ${sinFuerza[0].toLowerCase()}` : '', !g['Cardio'] ? 'sumá cardio' : '', top && hechos.length >= 4 && top.n / hechos.length >= 0.5 ? `no repitas "${top.titulo}" más de 2 veces por semana` : '', out.repetidos[0] ? `cambiá ${out.repetidos[0].x}` : ''].filter(Boolean).slice(0, 3).join(', ') + '.' : 'Venís bien. Para seguir progresando, subí cargas o reps de a poco y anotalo en las notas del día.';
  if (out.consejo === 'Para la próxima quincena: .') out.consejo = hechos.length < 5 ? 'Para la próxima quincena: lo primero es entrenar más seguido y marcarlo en la app. Sin eso, el resto no importa.' : 'Para la próxima quincena: corregí lo de arriba de a una cosa por vez.';
  return out;
}

// Los días de revisión son el 1 y el 16 de cada mes (miran los 15 días anteriores)
export const esDiaRevision = (fecha) => fecha.slice(8) === '01' || fecha.slice(8) === '16';

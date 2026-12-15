// Rutinas de entreno: biblioteca editable por bloques, calendario por día y texto listo para WhatsApp
import { sb, S } from '../data.js';
import { esc, hoy, parse, DIAS, MESES } from '../util.js';
import * as L from '../logic.js';
import { toast, errorMsg, modal, cerrarModal } from '../ui.js';

export const FOCOS = { fuerza: 'Fuerza', cardio: 'Cardio', circuito: 'Circuito', boxeo: 'Boxeo', running: 'Running', movilidad: 'Movilidad' };
export const ENFASIS = ['', 'pierna', 'torso', 'core', 'full body', 'empuje', 'tracción'];
export const FORMATOS = ['Series x reps', 'Circuito', 'EMOM', 'AMRAP', 'Tabata', 'Por tiempo', 'Libre'];

export const activos = () => S.entrenos.filter((e) => e.activo !== false);
export const porId = (id) => S.entrenos.find((e) => e.id === id);
export const planDel = (f) => S.entPlan.find((p) => p.fecha === f);

// Rutinas iniciales armadas a partir de tu agenda. Son un punto de partida: se editan todas.
const SEED = [
  { titulo: 'Básicos barra', foco: 'fuerza', enfasis: 'full body', bloques: [
    { nombre: 'Entrada en calor', formato: 'Circuito', detalle: '2 vueltas', ejercicios: ['Movilidad de cadera y hombros', '10 sentadillas sin peso', '10 flexiones'] },
    { nombre: 'Fuerza', formato: 'Series x reps', detalle: '4 x 6-8', ejercicios: ['Sentadilla con barra', 'Press banca', 'Peso muerto', 'Remo con barra'] },
    { nombre: 'Cardio', formato: 'Por tiempo', detalle: '30 min', ejercicios: ['Cinta o bici a ritmo moderado'] }] },
  { titulo: 'Full body máquinas', foco: 'fuerza', enfasis: 'full body', bloques: [
    { nombre: 'Fuerza', formato: 'Series x reps', detalle: '3 x 10-12', ejercicios: ['Prensa', 'Pecho en máquina', 'Jalón al pecho', 'Camilla de femorales', 'Hombros en máquina'] },
    { nombre: 'Cardio', formato: 'Por tiempo', detalle: '30 min', ejercicios: ['Escaladora o bici'] }] },
  { titulo: 'Full body mancuernas / smith', foco: 'fuerza', enfasis: 'full body', bloques: [
    { nombre: 'Fuerza', formato: 'Series x reps', detalle: '3 x 10', ejercicios: ['Sentadilla en smith', 'Press inclinado con mancuernas', 'Remo con mancuerna', 'Estocadas', 'Press militar'] },
    { nombre: 'Cardio', formato: 'Por tiempo', detalle: '30 min', ejercicios: ['Cinta inclinada'] }] },
  { titulo: 'Circuito + boxeo', foco: 'circuito', enfasis: 'full body', bloques: [
    { nombre: 'Circuito', formato: 'AMRAP', detalle: '20 min', ejercicios: ['10 burpees', '15 kettlebell swings', '20 mountain climbers', '10 sentadillas con salto'] },
    { nombre: 'Boxeo', formato: 'Por tiempo', detalle: '6 rounds de 3 min', ejercicios: ['Bolsa: combinaciones 1-2, 1-2-3, uppercuts'] }] },
  { titulo: 'Running', foco: 'running', enfasis: '', bloques: [
    { nombre: 'Carrera', formato: 'Por tiempo', detalle: '40-60 min', ejercicios: ['Ritmo cómodo, podés hablar'] }] },
];

export async function sembrarEntrenos() {
  if (S.entrenos.length) return;
  try { if (localStorage.getItem('il-ent-seed')) return; } catch { /* sin storage */ }
  const r = await sb.from('entrenos').insert(SEED).select();
  if (r.error) return;
  S.entrenos = r.data;
  try { localStorage.setItem('il-ent-seed', '1'); } catch { /* sin storage */ }
}

// La rutina es una caja de texto libre. Las viejas (armadas por bloques) se pasan a texto la primera vez.
export function textoRutina(e) {
  if (!e) return '';
  if (e.texto != null) return e.texto;
  const out = [];
  (e.bloques || []).forEach((b, i) => {
    const extra = [b.formato && b.formato !== 'Libre' ? b.formato : '', b.detalle].filter(Boolean).join(' · ');
    out.push(`*${i + 1}. ${b.nombre || 'Bloque'}*${extra ? ' (' + extra + ')' : ''}`);
    (b.ejercicios || []).filter(Boolean).forEach((x) => out.push(`• ${x}`));
    out.push('');
  });
  if (e.notas) out.push(`_${e.notas}_`);
  return out.join('\n').trim();
}
// El texto de un día: si lo ajustaste para esa fecha, ese; si no, el de la rutina.
export function textoDelDia(f) {
  const p = planDel(f); if (!p) return '';
  return p.texto != null ? p.texto : textoRutina(porId(p.entreno_id));
}
export const ajustado = (f) => planDel(f)?.texto != null;
// Texto para pegar en WhatsApp: si es de un día, arriba va la fecha y va el texto de ese día (ajustado o no).
export function textoWpp(e, f) {
  if (!e) return '';
  const d = f ? parse(f) : null;
  const cuerpo = f && planDel(f)?.entreno_id === e.id ? textoDelDia(f) : textoRutina(e);
  return [d ? `*ENTRENO · ${DIAS[d.getDay()].toUpperCase()} ${d.getDate()}/${d.getMonth() + 1}*` : '', `*${e.titulo}*`, '', cuerpo].filter((x, i) => i !== 0 || x).join('\n').trim();
}
export function diaHtml(f) {
  const t = textoDelDia(f);
  return t ? `<pre class="rut-txt">${esc(t)}</pre>` : '<p class="muted sm">Rutina vacía. Tocá ✎ para escribirla.</p>';
}

// Ajustar solo un día: copia el texto de la rutina a esa fecha y lo dejás como quieras. La rutina base no se toca.
export function ajustarDia(f, rerender) {
  const p = planDel(f); if (!p) return;
  const e = porId(p.entreno_id); const d = parse(f);
  modal(`Ajustar ${DIAS[d.getDay()].toLowerCase()} ${d.getDate()}/${d.getMonth() + 1}`, `<form id="f-aj" class="stack">
    <p class="muted sm">Rutina: <b>${esc(e?.titulo || '')}</b>. Lo que cambies acá vale solo para este día; la rutina base queda igual.</p>
    <textarea name="texto" class="rut-edit" rows="16">${esc(textoDelDia(f))}</textarea>
    <div class="row sp wrap"><button class="btn primary">Guardar</button><button type="button" class="btn" id="b-ajw">Guardar y copiar WhatsApp</button>
    ${p.texto != null ? '<button type="button" class="btn ghost" id="b-ajb">Volver a la rutina base</button>' : ''}</div></form>`, (m) => {
    const form = m.querySelector('#f-aj');
    const guardar = async (texto) => {
      const r = await sb.from('entreno_plan').update({ texto }).eq('id', p.id);
      if (r.error) { toast(errorMsg(r.error), true); return false; }
      p.texto = texto; return true;
    };
    form.onsubmit = async (ev) => { ev.preventDefault(); if (await guardar(form.texto.value.replace(/\s+$/, ''))) { cerrarModal(); toast('Día ajustado'); rerender(); } };
    m.querySelector('#b-ajw').onclick = async () => { if (await guardar(form.texto.value.replace(/\s+$/, ''))) { cerrarModal(); rerender(); copiar(textoWpp(e, f)); } };
    const b = m.querySelector('#b-ajb'); if (b) b.onclick = async () => { if (await guardar(null)) { cerrarModal(); toast('Volvió a la rutina base'); rerender(); } };
  });
}

export async function copiar(txt) {
  try { await navigator.clipboard.writeText(txt); toast('Copiado. Pegalo en WhatsApp'); return; } catch { /* sigue */ }
  modal('Copiá el texto', `<textarea rows="14" readonly>${esc(txt)}</textarea><p class="muted sm">Mantené apretado para seleccionar todo y copiar.</p>`, (m) => { const t = m.querySelector('textarea'); t.focus(); t.select(); });
}

export function bloquesHtml(e) {
  const t = textoRutina(e);
  return t ? `<pre class="rut-txt">${esc(t)}</pre>` : '<p class="muted sm">Rutina vacía. Tocá ✎ para escribirla.</p>';
}

// ---------- Editor ----------
export function editarRutina(e, rerender, onSaved) {
  const nueva = !e;
  modal(nueva ? 'Nueva rutina' : 'Editar rutina', `<form id="f-r" class="stack">
    <div class="row g"><label>Nombre<input name="titulo" value="${esc(e?.titulo || '')}" required placeholder="Ej: Pierna pesada"></label>
    <label>Tipo<select name="foco">${Object.entries(FOCOS).map(([k, l]) => `<option value="${k}" ${k === (e?.foco || 'fuerza') ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
    <label>Rutina<textarea name="texto" class="rut-edit" rows="16" placeholder="Escribila como quieras, igual que en WhatsApp.&#10;&#10;Entrada en calor&#10;- Bici 5 min&#10;&#10;Fuerza 4x8&#10;- Sentadilla&#10;- Press banca">${esc(textoRutina(e))}</textarea></label>
    <p class="muted sm">Lo que escribas acá es lo que se copia para WhatsApp. Tip: *texto* sale en negrita en WhatsApp.</p>
    <div class="row sp"><button class="btn primary">Guardar</button><button type="button" class="btn ghost" id="b-prev">Copiar para WhatsApp</button></div></form>`, (m) => {
    const f = m.querySelector('#f-r');
    m.querySelector('#b-prev').onclick = () => copiar(textoWpp({ titulo: f.titulo.value.trim() || 'Rutina', texto: f.texto.value }));
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const row = { titulo: f.titulo.value.trim(), foco: f.foco.value, texto: f.texto.value.replace(/\s+$/, '') };
      const r = nueva ? await sb.from('entrenos').insert(row).select().single() : await sb.from('entrenos').update(row).eq('id', e.id).select().single();
      if (r.error) return toast(errorMsg(r.error), true);
      if (nueva) S.entrenos.push(r.data); else Object.assign(e, row);
      cerrarModal(); toast('Rutina guardada'); onSaved?.(nueva ? r.data : e); rerender();
    };
  });
}

// ---------- Calendario ----------
export async function asignar(f, entrenoId) {
  const ya = planDel(f);
  if (!entrenoId) {
    if (!ya) return true;
    const r = await sb.from('entreno_plan').delete().eq('id', ya.id);
    if (r.error) { toast(errorMsg(r.error), true); return false; }
    S.entPlan = S.entPlan.filter((p) => p.id !== ya.id); return true;
  }
  const r = ya ? await sb.from('entreno_plan').update({ entreno_id: entrenoId, texto: null }).eq('id', ya.id).select().single()
    : await sb.from('entreno_plan').insert({ fecha: f, entreno_id: entrenoId }).select().single();
  if (r.error) { toast(errorMsg(r.error), true); return false; }
  if (ya) { ya.entreno_id = entrenoId; ya.texto = null; } else S.entPlan.push(r.data);
  return true;
}

// Marcar hecho también tilda el hábito "Entrenar" de ese día (así el XP no se duplica)
export async function toggleHecho(f) {
  const p = planDel(f); if (!p) return;
  const nuevo = !p.hecho;
  const r = await sb.from('entreno_plan').update({ hecho: nuevo }).eq('id', p.id);
  if (r.error) return toast(errorMsg(r.error), true);
  p.hecho = nuevo;
  if (p.hecho && f <= hoy()) {
    const h = S.habitos.find((x) => x.activo !== false && /entren/i.test(x.nombre) && (x.dias || []).includes(parse(f).getDay()));
    if (h && !L.hecho(h.id, f)) {
      const r2 = await sb.from('habito_log').insert({ habito_id: h.id, fecha: f }).select().single();
      if (!r2.error) { S.log.push(r2.data); toast(`💪 Entreno hecho · +${h.xp} XP Salud`); return; }
    }
    toast('💪 Entreno hecho');
  }
}

// Llena los días sin entreno de una semana según los bloques "Entreno: ..." de tu agenda
export async function llenarSemana(lunes) {
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  let n = 0;
  for (let i = 0; i < 7; i++) {
    const f = addD(lunes, i); if (planDel(f)) continue;
    const b = L.bloquesVista(f).find((x) => /entreno|running|boxeo|gym/i.test(x.titulo));
    if (!b) continue;
    const t = norm(b.titulo.replace(/^entreno:\s*/i, ''));
    const e = activos().find((x) => t.includes(norm(x.titulo)) || norm(x.titulo).includes(t.split(/\s[+(]/)[0].trim()));
    if (e && await asignar(f, e.id)) n++;
  }
  return n;
}
const addD = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const mesTxt = (f) => { const d = parse(f); return `${MESES[d.getMonth()]} ${d.getFullYear()}`; };

// ---------- Hora del entreno y moverlo ----------
const hm5 = (t) => String(t || '').slice(0, 5);
const sumarMin = (t, n) => { const [h, m] = hm5(t).split(':').map(Number); const x = Math.min(23 * 60 + 59, h * 60 + m + n); return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
// Hora del entreno de un día: la que le pusiste a ese día; si no, la del aviso "Entreno del día" (10:00 a 12:00 en tu plan).
export function horaEntreno(f) {
  const p = planDel(f); if (!p) return null;
  if (p.hora) return { desde: hm5(p.hora), hasta: p.hasta ? hm5(p.hasta) : sumarMin(p.hora, 120), propia: true };
  const d = parse(f).getDay();
  const a = (S.saludAvisos || []).find((x) => x.activo !== false && x.tipo === 'entreno' && /entreno del d[ií]a/i.test(x.titulo) && x.hora && (!x.desde || x.desde <= f) && (!x.hasta || f <= x.hasta) && (!x.dias || !x.dias.length || x.dias.includes(d)));
  return a ? { desde: hm5(a.hora), hasta: sumarMin(a.hora, 120), propia: false } : null;
}

// Cambiar el día, la hora o la rutina de un entreno. Si en el día nuevo ya había otro, se intercambian.
const CAMPOS_P = ['entreno_id', 'texto', 'notas', 'hecho', 'hora', 'hasta'];
export async function moverEntrenoA(f, destino, hora, hasta) {
  const p = planDel(f); if (!p) return false;
  if (destino === f) {
    const r = await sb.from('entreno_plan').update({ hora, hasta }).eq('id', p.id);
    if (r.error) { toast(errorMsg(r.error), true); return false; }
    Object.assign(p, { hora, hasta }); return true;
  }
  const q = planDel(destino);
  if (!q) {
    const r = await sb.from('entreno_plan').update({ fecha: destino, hora, hasta }).eq('id', p.id);
    if (r.error) { toast(errorMsg(r.error), true); return false; }
    Object.assign(p, { fecha: destino, hora, hasta }); return true;
  }
  const a = Object.fromEntries(CAMPOS_P.map((k) => [k, p[k] ?? null])); const b = Object.fromEntries(CAMPOS_P.map((k) => [k, q[k] ?? null]));
  Object.assign(a, { hora, hasta });
  const [r1, r2] = await Promise.all([sb.from('entreno_plan').update(a).eq('id', q.id), sb.from('entreno_plan').update(b).eq('id', p.id)]);
  if (r1.error || r2.error) { toast(errorMsg(r1.error || r2.error), true); return false; }
  Object.assign(q, a); Object.assign(p, b); toast('Se intercambiaron los dos entrenos'); return true;
}

export function moverEntreno(f, rerender, onMovido) {
  const p = planDel(f); if (!p) return;
  const h = horaEntreno(f) || { desde: '', hasta: '' };
  modal('Cambiar día u hora del entreno', `<form id="f-mv" class="stack">
    <p class="muted sm"><b>${esc(porId(p.entreno_id)?.titulo || '')}</b>. Te levantaste tarde o surgió algo: movelo. Si en el día nuevo había otro entreno, se intercambian.</p>
    <div class="row g"><label>Día<input name="fecha" type="date" value="${f}" required></label>
    <label>Desde<input name="hora" type="time" value="${h.desde}"></label><label>Hasta<input name="hasta" type="time" value="${h.hasta}"></label></div>
    <div class="row sp wrap"><button class="btn primary">Guardar</button>${p.hora ? '<button type="button" class="btn ghost" id="b-mvh">Volver a la hora del plan</button>' : ''}</div></form>`, (m) => {
    const fm = m.querySelector('#f-mv');
    fm.hora.onchange = () => { if (fm.hora.value && (!fm.hasta.value || fm.hasta.value <= fm.hora.value)) fm.hasta.value = sumarMin(fm.hora.value, 120); };
    fm.onsubmit = async (ev) => {
      ev.preventDefault();
      if (fm.hora.value && fm.hasta.value && fm.hasta.value <= fm.hora.value) return toast('"Hasta" tiene que ser después de "Desde"', true);
      const cambioHora = fm.hora.value !== h.desde || fm.hasta.value !== h.hasta;
      const hora = cambioHora || p.hora ? (fm.hora.value || null) : null; const hasta = hora ? (fm.hasta.value || null) : null;
      if (await moverEntrenoA(f, fm.fecha.value, hora, hasta)) { cerrarModal(); toast('Entreno movido'); onMovido?.(fm.fecha.value); rerender(); }
    };
    const b = m.querySelector('#b-mvh'); if (b) b.onclick = async () => { if (await moverEntrenoA(f, f, null, null)) { cerrarModal(); rerender(); } };
  });
}

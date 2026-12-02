// Salud > Plan: plan de suplementación, entreno y alimentación por mes, semana y día. Cajas de texto libres que se guardan solas.
import { sb, S } from '../data.js';
import { esc, hoy, fecha, addDias, parse, MESES, DIAS } from '../util.js';
import { toast, errorMsg } from '../ui.js';

let nivel = 'mes';
let ref = hoy();

const CAMPOS = [
  ['suplementos', 'Suplementación', 'Ej: café antes de entrenar, creatina 5 g por día…'],
  ['entreno', 'Entreno', 'Ej: fuerza lunes, miércoles y viernes; boxeo martes y jueves…'],
  ['alimentacion', 'Alimentación', 'Ej: proteína en cada comida; pollo, huevos, atún…'],
];
const lunesDe = (f) => { const d = parse(f).getDay(); return addDias(f, -((d + 6) % 7)); };
const clave = (niv, f) => (niv === 'mes' ? f.slice(0, 7) : niv === 'semana' ? lunesDe(f) : f);
const fila = (niv, k) => (S.saludPlan || []).find((x) => x.periodo === niv && x.clave === k);
const titulo = (niv, f) => {
  const d = parse(f);
  if (niv === 'mes') return `${MESES[d.getMonth()][0].toUpperCase() + MESES[d.getMonth()].slice(1)} ${d.getFullYear()}`;
  if (niv === 'semana') { const l = lunesDe(f); return `Semana del ${fecha(l)} al ${fecha(addDias(l, 6))}`; }
  return `${DIAS[d.getDay()]} ${fecha(f)}${f === hoy() ? ' · hoy' : ''}`;
};
const mover = (niv, f, n) => {
  if (niv === 'dia') return addDias(f, n);
  if (niv === 'semana') return addDias(f, 7 * n);
  const d = parse(f.slice(0, 7) + '-01'); d.setMonth(d.getMonth() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
};

export function html() {
  const k = clave(nivel, ref); const r = fila(nivel, k) || {};
  const padres = nivel === 'dia' ? [['mes', 'del mes'], ['semana', 'de la semana']] : nivel === 'semana' ? [['mes', 'del mes']] : [];
  const vacio = CAMPOS.every(([c]) => !r[c]);
  const ant = fila(nivel, clave(nivel, mover(nivel, ref, -1)));
  return `<div class="row sp wrap">
    <div class="seg" role="tablist">${[['mes', 'Mes'], ['semana', 'Semana'], ['dia', 'Día']].map(([n, l]) => `<button type="button" data-pniv="${n}" class="${nivel === n ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="row g0"><button class="btn sm ghost" data-pmov="-1" aria-label="Anterior">‹</button><b class="plan-tit">${esc(titulo(nivel, ref))}</b><button class="btn sm ghost" data-pmov="1" aria-label="Siguiente">›</button>${clave(nivel, ref) !== clave(nivel, hoy()) ? '<button class="btn sm" data-phoy="1">Hoy</button>' : ''}</div>
  </div>
  <p class="muted sm">Escribí como quieras. Se guarda solo cuando dejás de escribir. El plan del mes es la base; en la semana y el día anotás lo puntual.</p>
  ${vacio && ant && CAMPOS.some(([c]) => ant[c]) ? `<button class="btn sm" id="b-pcopia">Copiar el plan ${nivel === 'mes' ? 'del mes' : nivel === 'semana' ? 'de la semana' : 'del día'} anterior</button>` : ''}
  <div class="plan-salud">${CAMPOS.map(([c, l, ph]) => `<section class="card">
    <div class="row sp"><h2>${l}</h2><small class="muted" data-pest="${c}"></small></div>
    <textarea class="rut-edit plan-txt" data-pcampo="${c}" rows="9" placeholder="${esc(ph)}">${esc(r[c] || '')}</textarea>
    ${padres.map(([pn, pl]) => { const pr = fila(pn, clave(pn, ref)); return pr?.[c] ? `<details class="plan-padre"><summary class="muted sm">Ver plan ${pl}</summary><pre class="rut-txt">${esc(pr[c])}</pre></details>` : ''; }).join('')}
  </section>`).join('')}</div>`;
}

export function mount(v, rerender) {
  v.querySelectorAll('[data-pniv]').forEach((b) => b.onclick = () => { nivel = b.dataset.pniv; rerender(); });
  v.querySelectorAll('[data-pmov]').forEach((b) => b.onclick = () => { ref = mover(nivel, ref, Number(b.dataset.pmov)); rerender(); });
  const h = v.querySelector('[data-phoy]'); if (h) h.onclick = () => { ref = hoy(); rerender(); };
  const guardar = async (datos) => {
    const k = clave(nivel, ref); const prev = fila(nivel, k);
    const row = { periodo: nivel, clave: k, ...datos, actualizado: new Date().toISOString() };
    const r = await sb.from('salud_plan').upsert(row, { onConflict: 'user_id,periodo,clave' }).select().single();
    if (r.error) { toast(errorMsg(r.error), true); return false; }
    if (prev) Object.assign(prev, r.data); else (S.saludPlan ||= []).push(r.data);
    return true;
  };
  v.querySelectorAll('[data-pcampo]').forEach((t) => {
    let timer = null; const est = v.querySelector(`[data-pest="${t.dataset.pcampo}"]`);
    const go = async () => { clearTimeout(timer); timer = null; if (est) est.textContent = 'Guardando…'; const ok = await guardar({ [t.dataset.pcampo]: t.value.replace(/\s+$/, '') || null }); if (est) est.textContent = ok ? 'Guardado ✓' : 'No se guardó'; };
    t.oninput = () => { if (est) est.textContent = 'Sin guardar…'; clearTimeout(timer); timer = setTimeout(go, 900); };
    t.onblur = () => { if (timer) go(); };
  });
  const cp = v.querySelector('#b-pcopia');
  if (cp) cp.onclick = async () => { const ant = fila(nivel, clave(nivel, mover(nivel, ref, -1)));
    if (await guardar(Object.fromEntries(['suplementos', 'entreno', 'alimentacion'].map((c) => [c, ant[c] || null])))) { toast('Copiado. Editalo a gusto'); rerender(); } };
}

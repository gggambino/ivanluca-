// Calendario tipo Google Calendar, compartido por todas las secciones.
// Es UN solo calendario (la tabla tareas + la semana tipo). En cada sección se ve filtrado por sus áreas; en Inicio se ve todo.
// Día y Semana: grilla por horas (tocá un hueco para crear, arrastrá para mover, estirá el borde de abajo para cambiar la duración).
// Mes: grilla mensual (arrastrá una tarea a otro día para moverla).
import { sb, S } from '../data.js';
import { AREAS } from '../config.js';
import { esc, hoy, fecha, fechaLarga, addDias, parse, hm, MESES, DIAS } from '../util.js';
import * as L from '../logic.js';
import { toast, errorMsg, modal, cerrarModal, areaOpts } from '../ui.js';
import { editarTarea, personalizar, adivinarArea } from './plan.js';
import { planDel, porId, horaEntreno, moverEntrenoA } from './entrenos.js';

const INI = 6; const FIN = 24; const PX = 44; // horas visibles y alto de cada hora
const DC = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const ST = {};
const toMin = (t) => { const [h, m] = hm(t).split(':').map(Number); return h * 60 + (m || 0); };
const toHM = (n) => { n = Math.max(0, Math.min(23 * 60 + 59, Math.round(n))); return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`; };
const snap = (n, s = 15) => Math.round(n / s) * s;
const color = (a) => AREAS[a]?.c || 'var(--ink-3)';

function lsGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch { /* sin storage */ } }

function est(id) {
  if (!ST[id]) {
    const v = lsGet('ag-vista-' + id);
    ST[id] = { vista: ['dia', 'semana', 'mes'].includes(v) ? v : (window.innerWidth < 700 ? 'dia' : 'semana'), sel: hoy(), todo: false, scroll: null };
  }
  return ST[id];
}
const pasa = (st, cfg, area) => !cfg.areas || st.todo || (area && cfg.areas.includes(area));

// ---------- Datos de un día ----------
function timed(f, st, cfg) {
  const out = [];
  if (!L.diaPersonalizado(f)) L.bloquesDel(f).forEach((b) => out.push({ key: 'r:' + b.id, t: b.titulo, area: b.area || 'negocios', h1: toMin(b.desde), h2: b.hasta ? toMin(b.hasta) : null, blk: true, rut: true }));
  S.tareas.filter((t) => t.fecha === f && t.hora).forEach((t) => out.push({ key: 't:' + t.id, t: t.titulo, area: t.area, h1: toMin(t.hora), h2: t.hasta ? toMin(t.hasta) : null, blk: t.es_bloque, hecho: t.hecho, prio: t.prioridad === 1, id: t.id }));
  // El entreno del plan, con su hora (la del día si la cambiaste). Se arrastra para moverlo y se toca para abrirlo.
  const p = planDel(f); const he = p?.entreno_id && horaEntreno(f);
  if (he) out.push({ key: 'e:' + p.id, t: (p.hecho ? '✓ ' : '🏋 ') + (porId(p.entreno_id)?.titulo || 'Entreno'), area: 'salud', h1: toMin(he.desde), h2: toMin(he.hasta), hecho: p.hecho, ent: true });
  return out.filter((e) => pasa(st, cfg, e.area)).map((e) => ({ ...e, h2: e.h2 && e.h2 > e.h1 ? e.h2 : e.h1 + 30 }));
}
let fijosCache = new Map();
function soloLectura(f, st, cfg) {
  const out = [];
  const p = planDel(f); if (p?.entreno_id && !horaEntreno(f)) out.push({ t: (p.hecho ? '✓ ' : '🏋 ') + (porId(p.entreno_id)?.titulo || 'Entreno'), area: 'salud', ir: '#/salud/' + f });
  const mes = f.slice(0, 7);
  if (!fijosCache.has(mes)) fijosCache.set(mes, L.resumenMes(mes).fijosPend.filter((x) => x.dia_vto));
  fijosCache.get(mes).filter((x) => Number(x.dia_vto) === parse(f).getDate()).forEach((x) => out.push({ t: '💸 Vence ' + x.concepto, area: 'ingresos', ir: '#/plata' }));
  S.recordatorios.filter((r) => !(r.repetir === 'no' && r.hecho) && L.proximaFecha(r, f) === f)
    .forEach((r) => out.push({ t: (r.tipo === 'cumple' ? '🎂 ' : '⏰ ') + r.titulo, area: r.tipo === 'cumple' ? 'relaciones' : r.tipo === 'vencimiento' ? 'ingresos' : null, ir: '#/hoy' }));
  return out.filter((e) => pasa(st, cfg, e.area));
}
const sinHora = (f, st, cfg) => S.tareas.filter((t) => t.fecha === f && !t.hora && pasa(st, cfg, t.area));

// Eventos que se pisan: se reparten en columnas
function carriles(evs) {
  evs.sort((a, b) => a.h1 - b.h1 || b.h2 - a.h2);
  let grupo = []; let fin = -1;
  const cerrar = () => { const cols = []; grupo.forEach((e) => { let c = cols.findIndex((x) => x <= e.h1); if (c < 0) { c = cols.length; cols.push(0); } cols[c] = e.h2; e.col = c; }); grupo.forEach((e) => { e.ncol = cols.length; }); grupo = []; };
  evs.forEach((e) => { if (e.h1 >= fin) cerrar(); grupo.push(e); fin = Math.max(fin, e.h2); });
  cerrar(); return evs;
}

// ---------- HTML ----------
const chipT = (t, f) => `<button type="button" class="ag-chip ${t.hecho ? 'ok' : ''} ${t.es_bloque ? 'blk' : ''}" style="--c:${color(t.area)}" data-ag-mv="t:${t.id}" data-f="${f}" title="${esc(t.titulo)}">${t.hora ? `<small>${hm(t.hora)}</small> ` : ''}${t.prioridad === 1 ? '! ' : ''}${esc(t.titulo)}</button>`;
const chipRO = (x) => `<button type="button" class="ag-chip ro" style="--c:${color(x.area)}" data-ag-ro="${x.ir}" title="${esc(x.t)}">${esc(x.t)}</button>`;

function titulo(st) {
  if (st.vista === 'dia') return fechaLarga(st.sel) + (st.sel === hoy() ? ' · hoy' : '');
  if (st.vista === 'semana') { const l = L.inicioSemana(st.sel); return `${fecha(l)} – ${fecha(addDias(l, 6))}`; }
  const d = parse(st.sel); return `${MESES[d.getMonth()][0].toUpperCase() + MESES[d.getMonth()].slice(1)} ${d.getFullYear()}`;
}

export function html(id, cfg = {}) {
  const st = est(id); fijosCache = new Map();
  const bar = `<div class="ag-bar">
    <div class="seg ag-seg">${[['dia', 'Día'], ['semana', 'Semana'], ['mes', 'Mes']].map(([k, l]) => `<button type="button" data-ag-v="${k}" class="${st.vista === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="ag-nav"><button type="button" class="btn sm ghost" data-ag-nav="-1" aria-label="Anterior">‹</button><b>${esc(titulo(st))}</b><button type="button" class="btn sm ghost" data-ag-nav="1" aria-label="Siguiente">›</button>${(st.vista === 'mes' ? st.sel.slice(0, 7) !== hoy().slice(0, 7) : st.vista === 'semana' ? L.inicioSemana(st.sel) !== L.inicioSemana(hoy()) : st.sel !== hoy()) ? '<button type="button" class="btn sm" data-ag-hoy="1">Hoy</button>' : ''}</div>
    <div class="ag-acc">${cfg.areas ? `<div class="seg ag-seg"><button type="button" data-ag-todo="0" class="${!st.todo ? 'on' : ''}">Esta sección</button><button type="button" data-ag-todo="1" class="${st.todo ? 'on' : ''}">Todo</button></div>` : ''}<button type="button" class="btn sm primary" data-ag-new="1">+ Nuevo</button></div>
  </div>`;
  const ayuda = st.vista === 'mes' ? 'Tocá un día para sumar algo. Arrastrá una tarea a otro día para moverla. Tocá el número para ver el día por horas.'
    : 'Tocá un hueco para crear. Arrastrá para mover (en el celu, mantené apretado y arrastrá). Estirá el borde de abajo para cambiar la duración. Lo punteado es tu semana tipo.';
  return `<div class="ag" data-ag="${id}">${bar}${st.vista === 'mes' ? mesHtml(st, cfg) : grillaHtml(st, cfg)}<p class="muted sm ag-ayuda">${ayuda}</p></div>`;
}

function grillaHtml(st, cfg) {
  const dias = st.vista === 'dia' ? [st.sel] : Array.from({ length: 7 }, (_, i) => addDias(L.inicioSemana(st.sel), i));
  const H = (FIN - INI) * PX; const h = hoy();
  const ahora = new Date(); const nowMin = ahora.getHours() * 60 + ahora.getMinutes();
  const col = (f) => carriles(timed(f, st, cfg)).map((e) => {
    const top = ((Math.max(e.h1, INI * 60) - INI * 60) / 60) * PX; const alto = Math.max(18, ((Math.min(e.h2, FIN * 60) - Math.max(e.h1, INI * 60)) / 60) * PX - 2);
    return `<div class="ag-ev ${e.blk ? 'blk' : ''} ${e.rut ? 'rut' : ''} ${e.hecho ? 'ok' : ''} ${alto < 34 ? 'corto' : ''}" style="top:${top}px;height:${alto}px;left:calc(${e.col} * 100% / ${e.ncol});width:calc(100% / ${e.ncol});--c:${color(e.area)}" data-ag-mv="${e.key}" data-f="${f}" data-h1="${e.h1}" data-h2="${e.h2}" title="${esc(e.t)}">
      <b>${e.prio ? '! ' : ''}${esc(e.t)}</b><small>${toHM(e.h1)}–${toHM(e.h2)}</small>
      ${e.id && !e.blk ? `<button type="button" class="ag-tk" data-ag-tk="${e.id}" aria-label="${e.hecho ? 'Desmarcar' : 'Completar'}">${e.hecho ? '✓' : ''}</button>` : ''}<i class="ag-rs" data-ag-rs="1"></i></div>`;
  }).join('') + (f === h && nowMin >= INI * 60 ? `<div class="ag-now" style="top:${((nowMin - INI * 60) / 60) * PX}px"></div>` : '');
  return `<div class="ag-scroll ${dias.length === 1 ? 'uno' : ''}" style="--n:${dias.length};--px:${PX}px">
    <div class="ag-top">
      <div class="ag-row ag-head"><span></span>${dias.map((f) => `<button type="button" class="ag-dh ${f === h ? 'hoy' : ''}" data-ag-ir="${f}"><small>${DC[parse(f).getDay()]}</small><b>${parse(f).getDate()}</b></button>`).join('')}</div>
      <div class="ag-row ag-all"><span class="ag-lbl">sin hora</span>${dias.map((f) => `<div class="ag-allc" data-ag-dia="${f}">${soloLectura(f, st, cfg).map(chipRO).join('')}${sinHora(f, st, cfg).map((t) => chipT(t, f)).join('')}</div>`).join('')}</div>
    </div>
    <div class="ag-row ag-body"><div class="ag-hrs" style="height:${H}px">${Array.from({ length: FIN - INI }, (_, i) => i ? `<span style="top:${i * PX}px">${String(INI + i).padStart(2, '0')}:00</span>` : '').join('')}</div>
      ${dias.map((f) => `<div class="ag-col ${f === h ? 'hoy' : ''}" data-ag-col="${f}" style="height:${H}px">${col(f)}</div>`).join('')}</div>
  </div>`;
}

function mesHtml(st, cfg) {
  const ini = L.inicioMes(st.sel); const d0 = parse(ini); const n = new Date(d0.getFullYear(), d0.getMonth() + 1, 0).getDate();
  const blancos = (d0.getDay() + 6) % 7; const h = hoy();
  const celda = (f) => {
    const ts = S.tareas.filter((t) => t.fecha === f && pasa(st, cfg, t.area)).sort((a, b) => (hm(a.hora) || '99') < (hm(b.hora) || '99') ? -1 : 1);
    const ro = soloLectura(f, st, cfg); const max = 3; const items = [...ro.map(chipRO), ...ts.map((t) => chipT(t, f))];
    return `<div class="ag-mc ${f === h ? 'hoy' : ''} ${f < h ? 'pas' : ''}" data-ag-dia="${f}"><button type="button" class="ag-mn" data-ag-ir="${f}" aria-label="${esc(fechaLarga(f))}">${parse(f).getDate()}</button>${items.slice(0, max).join('')}${items.length > max ? `<button type="button" class="ag-mas" data-ag-ir="${f}">+${items.length - max} más</button>` : ''}</div>`;
  };
  return `<div class="ag-mes">${['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((x) => `<span class="ag-mh">${x}</span>`).join('')}${'<span class="ag-mc vac"></span>'.repeat(blancos)}${Array.from({ length: n }, (_, i) => celda(addDias(ini, i))).join('')}</div>`;
}

// ---------- Guardar ----------
async function tareaDe(key, f) {
  if (key.startsWith('t:')) return S.tareas.find((x) => x.id === key.slice(2));
  const nuevos = await personalizar(f); // bloque de la semana tipo: ese día pasa a ser propio
  return nuevos ? nuevos.find((x) => x._rut === key.slice(2)) : null;
}
async function aplicar(key, f, patchDe, rerender) {
  if (key.startsWith('e:')) { // entreno del plan: cambia día y hora en entreno_plan
    const h = horaEntreno(f); const pt = patchDe({ hora: h?.desde, hasta: h?.hasta, es_bloque: true });
    await moverEntrenoA(f, pt.fecha || f, pt.hora ?? (h?.desde || null), pt.hasta ?? (h?.hasta || null)); rerender(); return;
  }
  const t = await tareaDe(key, f); if (!t) { rerender(); return; }
  const patch = patchDe(t);
  const r = await sb.from('tareas').update(patch).eq('id', t.id);
  if (r.error) { toast(errorMsg(r.error), true); rerender(); return; }
  Object.assign(t, patch); rerender();
}

function crear(f, min, cfg, rerender) {
  const a0 = cfg.areas?.[0] || '';
  modal('Nuevo en el calendario', `<form id="f-ag" class="stack">
    <label>Qué<input name="titulo" placeholder="Ej: grabar reels, turno médico, pagar luz…" required></label>
    <div class="row g"><label>Día<input name="fecha" type="date" value="${f}" required></label>
    <label>Desde<input name="hora" type="time" value="${min != null ? toHM(min) : ''}"></label><label>Hasta<input name="hasta" type="time" value="${min != null ? toHM(min + 60) : ''}"></label></div>
    <div class="row g"><label>Área<select name="area">${a0 ? '' : '<option value="">Automática</option>'}${areaOpts(a0)}</select></label>
    <label>Tipo<select name="tipo"><option value="t">Tarea (se tilda, suma XP)</option><option value="b">Bloque de agenda</option></select></label></div>
    <label class="chk"><input type="checkbox" name="prio"> <span>Prioridad alta</span></label>
    <button class="btn primary">Guardar</button></form>`, (m) => {
    const fm = m.querySelector('#f-ag');
    fm.hora.onchange = () => { if (fm.hora.value && (!fm.hasta.value || fm.hasta.value <= fm.hora.value)) fm.hasta.value = toHM(toMin(fm.hora.value) + 60); };
    fm.onsubmit = async (e) => {
      e.preventDefault();
      const tit = fm.titulo.value.trim(); if (!tit) return;
      const row = { titulo: tit, fecha: fm.fecha.value, hora: fm.hora.value || null, hasta: fm.hora.value ? (fm.hasta.value || null) : null, area: fm.area.value || adivinarArea(tit), es_bloque: fm.tipo.value === 'b', prioridad: fm.prio.checked ? 1 : 2 };
      if (row.es_bloque && !row.hora) return toast('Un bloque necesita hora de inicio', true);
      if (row.hasta && row.hora && row.hasta <= row.hora) return toast('"Hasta" tiene que ser después de "Desde"', true);
      const r = await sb.from('tareas').insert(row).select().single();
      if (r.error) return toast(errorMsg(r.error), true);
      S.tareas.push(r.data); cerrarModal(); toast('Agendado'); rerender();
    };
  });
}

// ---------- Arrastrar (mouse y touch) ----------
let D = null; let suprimir = 0; let instalado = false;
function finDrag() {
  if (!D) return; clearTimeout(D.timer); D.ghost?.remove(); D.el.classList.remove('ag-drag');
  document.querySelectorAll('.ag-over').forEach((x) => x.classList.remove('ag-over'));
  document.body.classList.remove('ag-dragging'); D = null;
}
function activar() {
  D.activo = true; clearTimeout(D.timer); D.el.classList.add('ag-drag'); document.body.classList.add('ag-dragging');
  if (!D.rs) {
    const r = D.el.getBoundingClientRect(); const g = D.el.cloneNode(true);
    g.classList.add('ag-ghost'); g.classList.remove('ag-drag'); Object.assign(g.style, { width: Math.max(120, r.width) + 'px', height: Math.min(r.height, 60) + 'px', left: r.left + 'px', top: r.top + 'px' });
    g.insertAdjacentHTML('beforeend', '<em class="ag-gl"></em>'); document.body.appendChild(g); D.ghost = g;
  }
  navigator.vibrate?.(15);
}
function moverDrag(e) {
  const sc = D.el.closest('.ag-scroll');
  if (sc) { const r = sc.getBoundingClientRect(); if (e.clientY > r.bottom - 40) sc.scrollTop += 10; else if (e.clientY < r.top + 90 && D.el.closest('.ag-col')) sc.scrollTop -= 10; }
  if (D.rs) {
    const col = D.el.closest('[data-ag-col]'); const r = col.getBoundingClientRect();
    D.nh2 = Math.max(D.h1 + 15, Math.min(FIN * 60, snap(INI * 60 + ((e.clientY - r.top) / PX) * 60)));
    D.el.style.height = ((D.nh2 - D.h1) / 60) * PX - 2 + 'px';
    const s = D.el.querySelector('small'); if (s) s.textContent = `${toHM(D.h1)}–${toHM(D.nh2)}`;
    return;
  }
  Object.assign(D.ghost.style, { left: e.clientX - Math.min(D.offX, 110) + 'px', top: e.clientY - Math.min(D.offY, 50) + 'px' });
  const t = document.elementFromPoint(e.clientX, e.clientY);
  const col = t?.closest('[data-ag-col]'); const cel = !col && t?.closest('[data-ag-dia]');
  document.querySelectorAll('.ag-over').forEach((x) => x.classList.remove('ag-over'));
  const gl = D.ghost.querySelector('.ag-gl');
  if (col) {
    const r = col.getBoundingClientRect(); const m = Math.max(0, snap(INI * 60 + ((e.clientY - Math.min(D.offY, 50) - r.top) / PX) * 60));
    D.dest = { f: col.dataset.agCol, min: m }; gl.textContent = `${DC[parse(D.dest.f).getDay()]} ${parse(D.dest.f).getDate()} · ${toHM(m)}`;
  } else if (cel) {
    cel.classList.add('ag-over'); D.dest = { f: cel.dataset.agDia, todoDia: cel.classList.contains('ag-allc') };
    gl.textContent = `${DC[parse(D.dest.f).getDay()]} ${parse(D.dest.f).getDate()}${D.dest.todoDia ? ' · sin hora' : ''}`;
  } else { D.dest = null; gl.textContent = ''; }
}
function soltar() {
  const { key, f, rerender, h1, h2 } = D;
  if (D.rs) { const fin = D.nh2; if (fin && fin !== h2) aplicar(key, f, () => ({ hasta: toHM(fin) }), rerender); return; }
  const dest = D.dest; if (!dest) return;
  if (dest.min != null) {
    const dur = h1 != null && h2 != null ? h2 - h1 : 60;
    if (dest.f === f && dest.min === h1) return;
    aplicar(key, f, () => ({ fecha: dest.f, hora: toHM(dest.min), hasta: toHM(Math.min(dest.min + dur, 24 * 60 - 1)) }), rerender);
  } else {
    if (dest.f === f && !dest.todoDia) return;
    if (dest.todoDia && key.startsWith('r:')) return toast('Un bloque de agenda necesita hora', true);
    aplicar(key, f, (t) => (dest.todoDia ? (t.es_bloque ? { fecha: dest.f } : { fecha: dest.f, hora: null, hasta: null }) : { fecha: dest.f }), rerender);
  }
}
function instalar() {
  if (instalado) return; instalado = true;
  window.addEventListener('pointermove', (e) => {
    if (!D || e.pointerId !== D.pid) return;
    const dist = Math.hypot(e.clientX - D.x0, e.clientY - D.y0);
    if (!D.activo) { if (D.touch) { if (dist > 8) finDrag(); } else if (dist > 4) activar(); return; }
    e.preventDefault(); moverDrag(e);
  }, { passive: false });
  window.addEventListener('pointerup', (e) => { if (!D || e.pointerId !== D.pid) return; if (D.activo) { suprimir = Date.now(); soltar(); } finDrag(); });
  window.addEventListener('pointercancel', () => finDrag());
  // mientras se arrastra con el dedo, la página no scrollea
  window.addEventListener('touchmove', (e) => { if (D?.activo) e.preventDefault(); }, { passive: false });
}

// ---------- Eventos ----------
export function mount(v, id, cfg = {}, rerender) {
  const root = v.querySelector(`[data-ag="${id}"]`); if (!root) return;
  const st = est(id); instalar();
  const sc = root.querySelector('.ag-scroll');
  if (sc) { sc.scrollTop = st.scroll ?? (Math.max(0, (Math.min(new Date().getHours(), 20) - 1 - INI)) * PX); sc.onscroll = () => { st.scroll = sc.scrollTop; }; }
  root.oncontextmenu = (e) => { if (e.target.closest('[data-ag-mv]')) e.preventDefault(); };
  root.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('[data-ag-mv]'); if (!el || e.target.closest('[data-ag-tk]') || e.button > 0) return;
    const rs = !!e.target.closest('[data-ag-rs]'); const r = el.getBoundingClientRect();
    D = { el, rs, key: el.dataset.agMv, f: el.dataset.f, x0: e.clientX, y0: e.clientY, offX: e.clientX - r.left, offY: e.clientY - r.top, pid: e.pointerId, touch: e.pointerType !== 'mouse', activo: false, rerender,
      h1: el.dataset.h1 ? Number(el.dataset.h1) : null, h2: el.dataset.h2 ? Number(el.dataset.h2) : null };
    if (D.touch) D.timer = setTimeout(() => { if (D && !D.activo) activar(); }, 350);
  });
  root.onclick = async (e) => {
    if (Date.now() - suprimir < 400) return;
    const q = (s) => e.target.closest(s);
    let b;
    if ((b = q('[data-ag-v]'))) { st.vista = b.dataset.agV; st.scroll = null; lsSet('ag-vista-' + id, st.vista); return rerender(); }
    if ((b = q('[data-ag-nav]'))) {
      const n = Number(b.dataset.agNav);
      if (st.vista === 'mes') { const d = parse(st.sel); d.setDate(1); d.setMonth(d.getMonth() + n); st.sel = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; }
      else st.sel = addDias(st.sel, st.vista === 'semana' ? 7 * n : n);
      return rerender();
    }
    if (q('[data-ag-hoy]')) { st.sel = hoy(); return rerender(); }
    if ((b = q('[data-ag-todo]'))) { st.todo = b.dataset.agTodo === '1'; return rerender(); }
    if (q('[data-ag-new]')) return crear(st.vista === 'mes' && st.sel.slice(0, 7) === hoy().slice(0, 7) ? hoy() : st.sel, null, cfg, rerender);
    if ((b = q('[data-ag-tk]'))) {
      const t = S.tareas.find((x) => x.id === b.dataset.agTk); if (!t) return;
      const patch = { hecho: !t.hecho, hecho_en: !t.hecho ? new Date().toISOString() : null };
      const r = await sb.from('tareas').update(patch).eq('id', t.id);
      if (r.error) return toast(errorMsg(r.error), true);
      Object.assign(t, patch); if (t.hecho) toast(`+5 XP · ${AREAS[t.area]?.l || ''}`); return rerender();
    }
    if ((b = q('[data-ag-ro]'))) { location.hash = b.dataset.agRo; return; }
    if ((b = q('[data-ag-mv]'))) {
      const key = b.dataset.agMv;
      if (key.startsWith('e:')) { location.hash = '#/salud/' + b.dataset.f; return; }
      if (key.startsWith('t:')) { const t = S.tareas.find((x) => x.id === key.slice(2)); if (t) editarTarea(t, rerender); return; }
      const t = await tareaDe(key, b.dataset.f); rerender(); if (t) editarTarea(t, rerender); return;
    }
    if ((b = q('[data-ag-ir]'))) { st.sel = b.dataset.agIr; st.vista = 'dia'; st.scroll = null; return rerender(); }
    if ((b = q('[data-ag-col]'))) { const r = b.getBoundingClientRect(); return crear(b.dataset.agCol, Math.min(23 * 60, snap(INI * 60 + ((e.clientY - r.top) / PX) * 60, 30)), cfg, rerender); }
    if ((b = q('[data-ag-dia]'))) return crear(b.dataset.agDia, null, cfg, rerender);
  };
}

// Avisos del plan de salud: comidas, entreno, controles y reglas que tocan cada día. Todos editables.
import { sb, S } from '../data.js';
import { esc, hoy, parse, fecha, hm, DIAS, DIAS_C } from '../util.js';
import { toast, errorMsg, modal, cerrarModal, vacio } from '../ui.js';
import * as E from './entrenos.js';

export const TIPOS = { comida: ['🍽', 'Comida'], entreno: ['💪', 'Entreno'], control: ['⚖️', 'Control'], regla: ['📌', 'Regla'], descanso: ['😴', 'Descanso'], otro: ['•', 'Otro'] };
const ic = (t) => (TIPOS[t] || TIPOS.otro)[0];

// Qué avisos tocan una fecha: activos, dentro de su rango y en ese día de la semana (o sin días = todos)
export function avisosDel(f) {
  const d = parse(f).getDay();
  return (S.saludAvisos || []).filter((a) => a.activo !== false && (!a.desde || a.desde <= f) && (!a.hasta || f <= a.hasta) && (!a.dias || !a.dias.length || a.dias.includes(d)))
    .sort((a, b) => (hm(a.hora) || '') < (hm(b.hora) || '') ? -1 : (hm(a.hora) || '') > (hm(b.hora) || '') ? 1 : 0);
}

// El aviso "Entreno del día" muestra la rutina que toca; si ese día no hay rutina, no aparece.
function tituloAviso(a, f) {
  if (a.tipo === 'entreno' && /entreno del d[ií]a/i.test(a.titulo)) {
    const p = E.planDel(f); const e = p && E.porId(p.entreno_id);
    return e ? `Entreno: ${e.titulo}` : null;
  }
  return a.titulo;
}
export const lineasDel = (f) => avisosDel(f).map((a) => ({ a, t: tituloAviso(a, f) })).filter((x) => x.t);

// Texto del día completo para WhatsApp: avisos con hora + entreno (ajustado si lo ajustaste)
export function textoDia(f) {
  const d = parse(f); const ls = lineasDel(f);
  const out = [`*${DIAS[d.getDay()].toUpperCase()} ${d.getDate()}/${d.getMonth() + 1} · PLAN DEL DÍA*`];
  const fijos = ls.filter((x) => !x.a.hora); const conHora = ls.filter((x) => x.a.hora);
  if (fijos.length) { out.push(''); fijos.forEach(({ a, t }) => out.push(`${ic(a.tipo)} *${t}*${a.texto ? ': ' + a.texto : ''}`)); }
  if (conHora.length) { out.push(''); conHora.forEach(({ a, t }) => out.push(`${hm(a.hora)} ${ic(a.tipo)} *${t}*${a.texto && a.tipo !== 'entreno' ? '\n   ' + a.texto : ''}`)); }
  const p = E.planDel(f); const e = p && E.porId(p.entreno_id);
  if (e) { out.push('', '———', '', E.textoWpp(e, f)); }
  return out.join('\n').trim();
}

// Tarjeta "Hoy toca": la lista del día con hora, lo que ya pasó en gris
export function hoyTocaHtml(f, { titulo = 'Hoy toca', compacto = false } = {}) {
  const ls = lineasDel(f); const ahora = new Date(); const hhmm = `${String(ahora.getHours()).padStart(2, '0')}:${String(ahora.getMinutes()).padStart(2, '0')}`;
  const esHoy = f === hoy();
  return `<section class="card avisos">
    <div class="row sp wrap"><h2>${esc(titulo)}</h2><span class="row g0"><button class="btn sm primary" data-wppdia="${f}">Copiar día para WhatsApp</button>${compacto ? '<a class="btn sm ghost" href="#/salud">Salud →</a>' : '<button class="btn sm ghost" data-avtab="1">Editar avisos</button>'}</span></div>
    ${ls.length ? `<ul class="av-list">${ls.map(({ a, t }) => { const paso = esHoy && a.hora && hm(a.hora) < hhmm;
      return `<li class="av av-${esc(a.tipo)} ${paso ? 'paso' : ''}"><span class="av-h">${a.hora ? hm(a.hora) : 'Todo el día'}</span><span class="av-i">${ic(a.tipo)}</span>
        <span class="av-t"><b>${esc(t)}</b>${a.texto ? `<small>${esc(a.texto)}</small>` : ''}</span>
        ${compacto ? '' : `<button class="btn sm ghost" data-eav="${a.id}" aria-label="Editar aviso">✎</button>`}</li>`; }).join('')}</ul>` : vacio('Sin avisos para este día.')}
  </section>`;
}

// ---------- Gestión: lista de todos los avisos ----------
const diasTxt = (a) => !a.dias || !a.dias.length || a.dias.length === 7 ? 'todos los días' : a.dias.slice().sort((x, y) => ((x + 6) % 7) - ((y + 6) % 7)).map((d) => DIAS[d].slice(0, 3)).join(', ');
const rangoTxt = (a) => a.desde && a.desde === a.hasta ? `el ${fecha(a.desde)}` : `${a.desde ? 'del ' + fecha(a.desde) : ''}${a.hasta ? ' al ' + fecha(a.hasta) : ''}`;

export function gestionHtml() {
  const xs = [...(S.saludAvisos || [])].sort((a, b) => (a.tipo + (hm(a.hora) || '')) < (b.tipo + (hm(b.hora) || '')) ? -1 : 1);
  const grupos = Object.keys(TIPOS).map((k) => [k, xs.filter((a) => (TIPOS[a.tipo] ? a.tipo : 'otro') === k)]).filter(([, g]) => g.length);
  return `${hoyTocaHtml(hoy(), { titulo: 'Así queda hoy' })}
  <div class="row sp"><p class="muted sm">Estos avisos salen en Salud, en Hoy y en tu mail de las 7. Cambiá la hora, el texto o los días, o apagalos.</p><button class="btn primary" id="b-nav">+ Nuevo aviso</button></div>
  ${grupos.map(([k, g]) => `<section class="card"><h2>${TIPOS[k][0]} ${TIPOS[k][1]}</h2><ul class="list">${g.map((a) => `<li class="${a.activo === false ? 'off' : ''}">
    <span class="sm av-h">${a.hora ? hm(a.hora) : '—'}</span><span class="t">${esc(a.titulo)}<br><small class="muted">${diasTxt(a)} · ${rangoTxt(a)}</small></span>
    <button class="btn sm ghost" data-onav="${a.id}">${a.activo === false ? 'Prender' : 'Apagar'}</button><button class="btn sm ghost" data-eav="${a.id}" aria-label="Editar">✎</button></li>`).join('')}</ul></section>`).join('') || vacio('Sin avisos.')}`;
}

export function editarAviso(a, rerender) {
  const nuevo = !a; a ||= { tipo: 'comida', dias: [0, 1, 2, 3, 4, 5, 6], desde: hoy() };
  modal(nuevo ? 'Nuevo aviso' : 'Editar aviso', `<form id="f-av" class="stack">
    <div class="row g"><label>Hora<input name="hora" type="time" value="${hm(a.hora)}"></label>
    <label>Tipo<select name="tipo">${Object.entries(TIPOS).map(([k, [i, l]]) => `<option value="${k}" ${k === a.tipo ? 'selected' : ''}>${i} ${l}</option>`).join('')}</select></label></div>
    <label>Título<input name="titulo" required value="${esc(a.titulo || '')}" placeholder="Ej: Merienda"></label>
    <label>Detalle<textarea name="texto" rows="4" placeholder="Qué y cuánto">${esc(a.texto || '')}</textarea></label>
    <div><span class="sm muted">Días (ninguno = todos)</span><div class="chips">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<label class="pick"><input type="checkbox" name="dia" value="${d}" ${(a.dias || []).includes(d) ? 'checked' : ''}><span>${DIAS_C[d]}</span></label>`).join('')}</div></div>
    <div class="row g"><label>Desde<input name="desde" type="date" value="${a.desde || ''}"></label><label>Hasta<input name="hasta" type="date" value="${a.hasta || ''}"></label></div>
    <p class="muted sm">Sin hora = aparece arriba como "todo el día". Para un solo día, poné la misma fecha en desde y hasta.</p>
    <div class="row sp"><button class="btn primary">Guardar</button>${nuevo ? '' : '<button type="button" class="btn ghost red" id="b-dav">Borrar</button>'}</div></form>`, (m) => {
    const f = m.querySelector('#f-av');
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const dias = [...f.querySelectorAll('[name=dia]:checked')].map((x) => Number(x.value));
      const row = { hora: f.hora.value || null, tipo: f.tipo.value, titulo: f.titulo.value.trim(), texto: f.texto.value.trim() || null, dias: dias.length ? dias : null, desde: f.desde.value || null, hasta: f.hasta.value || null };
      const r = nuevo ? await sb.from('salud_avisos').insert(row).select().single() : await sb.from('salud_avisos').update(row).eq('id', a.id).select().single();
      if (r.error) return toast(errorMsg(r.error), true);
      if (nuevo) S.saludAvisos.push(r.data); else Object.assign(a, r.data);
      cerrarModal(); toast('Aviso guardado'); rerender();
    };
    const del = m.querySelector('#b-dav'); if (del) del.onclick = async () => {
      const r = await sb.from('salud_avisos').delete().eq('id', a.id); if (r.error) return toast(errorMsg(r.error), true);
      S.saludAvisos = S.saludAvisos.filter((x) => x.id !== a.id); cerrarModal(); toast('Aviso borrado'); rerender(); };
  });
}

export function mount(v, rerender, irAvisos) {
  v.querySelectorAll('[data-wppdia]').forEach((b) => b.onclick = () => E.copiar(textoDia(b.dataset.wppdia)));
  v.querySelectorAll('[data-eav]').forEach((b) => b.onclick = () => editarAviso(S.saludAvisos.find((x) => x.id === b.dataset.eav), rerender));
  v.querySelectorAll('[data-avtab]').forEach((b) => b.onclick = () => irAvisos?.());
  const n = v.querySelector('#b-nav'); if (n) n.onclick = () => editarAviso(null, rerender);
  v.querySelectorAll('[data-onav]').forEach((b) => b.onclick = async () => {
    const a = S.saludAvisos.find((x) => x.id === b.dataset.onav); const activo = a.activo === false;
    const r = await sb.from('salud_avisos').update({ activo }).eq('id', a.id); if (r.error) return toast(errorMsg(r.error), true);
    a.activo = activo; rerender(); });
}

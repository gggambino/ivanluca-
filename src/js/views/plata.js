import { sb, S, bb, bbSesion, sincronizarBB } from '../data.js';
import { CAT_GASTO, CAT_INGRESO } from '../config.js';
import { esc, hoy, money, fecha, fechaLarga, MESES, DIAS, parse, addDias, sum } from '../util.js';
import * as L from '../logic.js';
import { toast, errorMsg, vacio, bar, modal, cerrarModal } from '../ui.js';
import { revisarAutomaticos } from './objetivos.js';
import * as Deseos from './deseos.js';
import { abrirExportar } from './exportar.js';

import * as Ag from './agenda.js';
const AGC = { areas: ['ingresos', 'negocios'] };
let tab = 'dia';
let sel = hoy();

const PALETA = ['#FF6B2C', '#2563EB', '#16A34A', '#C2559F', '#F59E0B', '#0EA5A4', '#7E57C2', '#E5484D', '#0B1F3A', '#8A9AB0', '#A3722B', '#3F7AC8'];
export const catsGasto = () => (S.perfil?.categorias_gasto?.length ? S.perfil.categorias_gasto : CAT_GASTO);
const colorCat = (c) => { if (c === 'Gastos fijos') return '#0B1F3A'; const i = catsGasto().indexOf(c); return PALETA[(i < 0 ? catsGasto().length + (c || '').length : i) % PALETA.length]; };
const mesDe = (f) => f.slice(0, 7);
const mesLabel = (m) => `${MESES[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
const movsEntre = (a, b) => S.movs.filter((m) => m.fecha >= a && m.fecha <= b);
const gastosDe = (xs) => xs.filter((m) => m.tipo === 'gasto' && m.estado === 'hecho');
const ingresosDe = (xs) => xs.filter((m) => m.tipo === 'ingreso' && m.estado === 'hecho');
const bbEntre = (a, b) => S.ingBB.filter((x) => x.fecha >= a && x.fecha <= b);
const PRIO_ORD = { esencial: 0, deuda: 1, deseo: 2 }; const PRIO_TXT = { esencial: 'Esencial', deuda: 'Deuda', deseo: 'Deseo' };
// Pagos de gastos fijos como registro en las listas del día a día (fecha y hora). No suman al gasto por día.
const ymdLoc = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function pagosFijosEntre(a, b) {
  return S.fijosPagos.map((p) => { const f = S.fijos.find((x) => x.id === p.fijo_id); if (!f) return null;
    const ts = p.pagado_ts ? new Date(p.pagado_ts) : null; const fecha = ts ? ymdLoc(ts) : (p.pagado_en || p.mes + '-01');
    return { p, f, fecha, hora: ts ? `${String(ts.getHours()).padStart(2, '0')}:${String(ts.getMinutes()).padStart(2, '0')}` : '', orden: p.pagado_ts || fecha }; })
    .filter((x) => x && x.fecha >= a && x.fecha <= b).sort((x, y) => (x.orden < y.orden ? 1 : -1));
}
const pagoFijoLi = (x, conFecha) => `<li class="pago-fijo"><span class="dot" style="background:var(--ink-3, #8A9AB0)"></span>${conFecha ? `<span class="muted sm">${fecha(x.fecha)}</span>` : ''}
  <span class="t">${esc(x.f.concepto)} <small class="chip" style="--c:var(--green)">Fijo pagado</small>${x.hora ? ` <small class="muted">${x.hora} h</small>` : ''}</span><b class="muted" title="Ya está en gastos fijos, no suma al gasto del día">${money(x.p.monto)}</b></li>`;
const conPagos = (movs, pagos, conFecha) => [...movs.map((m) => ({ f: m.fecha, h: movLi(m, conFecha) })), ...pagos.map((x) => ({ f: x.fecha, h: pagoFijoLi(x, conFecha) }))]
  .sort((a, b) => (a.f < b.f ? 1 : a.f > b.f ? -1 : 0)).map((x) => x.h).join('');
const notaPagos = (pagos) => (pagos.length ? `<p class="muted sm">Los "Fijo pagado" son registro de cuándo pagaste: no suman al gasto del día (ya están en gastos fijos).</p>` : '');
const porCat = (xs) => Object.entries(xs.reduce((o, m) => { const k = m.categoria || 'Otros'; o[k] = (o[k] || 0) + Number(m.monto); return o; }, {})).sort((a, b) => b[1] - a[1]);

// Cuentas a pagar entre dos fechas: gastos "a pagar" con fecha en el rango (o vencidos) + fijos que vencen en el rango y no están pagados
function cuentasEntre(a, b) {
  const pend = S.movs.filter((m) => m.tipo === 'gasto' && m.estado === 'pendiente' && m.fecha <= b).map((m) => ({ k: 'm', id: m.id, f: m.fecha, t: m.detalle || m.categoria, monto: Number(m.monto), venc: m.fecha < hoy() }));
  const fijos = [];
  for (let f = a; f <= b; f = addDias(f, 1)) {
    const d = parse(f).getDate(); const mes = mesDe(f);
    S.fijos.filter((x) => L.fijoVigente(x, mes) && x.dia_vto === d).forEach((x) => { if (!S.fijosPagos.some((p) => p.fijo_id === x.id && p.mes === mes)) fijos.push({ k: 'f', id: x.id, mes, f, t: x.concepto, monto: L.montoFijoMes(x, mes), venc: f < hoy() }); });
  }
  // fijos ya vencidos del mes en curso que siguen sin pagar
  if (a <= hoy() && hoy() <= b) L.fijosPorVencer(0).filter((x) => x.vencido).forEach((x) => { if (!fijos.some((y) => y.id === x.id)) fijos.push({ k: 'f', id: x.id, mes: mesDe(hoy()), f: `${mesDe(hoy())}-${String(x.dia_vto).padStart(2, '0')}`, t: x.concepto, monto: Number(x.monto), venc: true }); });
  return [...pend, ...fijos].sort((x, y) => (x.f < y.f ? -1 : 1));
}

export function html() {
  const tabs = [['dia', 'Día'], ['semana', 'Semana'], ['mes', 'Mes'], ['cuentas', 'Cuentas'], ['deseos', 'Deseos'], ['calendario', 'Calendario']];
  return `
  <header class="top"><div><p class="muted up">Ingresos, gastos y resultado</p><h1>Plata</h1></div>
    <div class="row g"><button class="btn primary" data-nuevo="gasto">+ Gasto</button><button class="btn" data-nuevo="ingreso">+ Ingreso</button><button class="btn ghost" id="b-exp" title="Descargar en Excel o CSV">⬇ Descargar</button></div></header>
  <nav class="tabs">${tabs.map(([k, l]) => `<a href="javascript:void 0" data-tab="${k}" class="${tab === k ? 'on' : ''}">${l}</a>`).join('')}</nav>
  ${tab === 'dia' ? diaHtml() : tab === 'semana' ? semanaHtml() : tab === 'mes' ? mesHtml() : tab === 'deseos' ? Deseos.html() : tab === 'calendario' ? Ag.html('plata', AGC) : cuentasHtml()}`;
}

const navFecha = (txt, paso) => `<div class="mes"><button class="btn sm ghost" data-nav="${paso === 'm' ? '-m' : -paso}" aria-label="Anterior">‹</button><b>${txt}</b><button class="btn sm ghost" data-nav="${paso}" aria-label="Siguiente">›</button>${sel !== hoy() && paso !== 'm' ? '<button class="btn sm" data-hoy="1">Hoy</button>' : ''}</div>`;

const movLi = (m, conFecha) => `<li><span class="dot" style="background:${m.tipo === 'ingreso' ? 'var(--green)' : colorCat(m.categoria)}"></span>${conFecha ? `<span class="muted sm">${fecha(m.fecha)}</span>` : ''}
  <span class="t">${esc(m.detalle || m.categoria || '')}${m.detalle ? ` <small class="muted">· ${esc(m.categoria || '')}</small>` : ''}${m.fijo_id ? (() => { const fj = S.fijos.find((x) => x.id === m.fijo_id); return fj ? ` <small class="chip" style="--c:var(--blue, #2563EB)">de ${esc(fj.concepto)}</small>` : ''; })() : ''}${m.estado === 'pendiente' ? ` <small class="chip" style="--c:var(--amber)">${m.tipo === 'gasto' ? 'a pagar' : 'a cobrar'}</small>` : ''}</span>
  <b class="${m.tipo === 'ingreso' ? 'green' : ''}">${m.tipo === 'ingreso' ? '+' : '−'}${money(m.monto)}</b>
  ${m.estado === 'pendiente' ? `<button class="btn sm" data-ok="${m.id}">${m.tipo === 'ingreso' ? 'Cobrado' : 'Pagado'}</button>` : ''}
  <button class="btn sm ghost" data-edm="${m.id}" aria-label="Editar">✎</button></li>`;

const cuentaLi = (c) => `<li><span class="ic">${c.k === 'f' ? '📌' : '💸'}</span><span class="t">${esc(c.t)} <small class="muted">${c.venc ? '<b class="red">vencido</b> · ' : ''}${fecha(c.f)}</small></span><b>${money(c.monto)}</b>
  <button class="btn sm ok" ${c.k === 'f' ? `data-pagafijo="${c.id}" data-mes="${c.mes}"` : `data-ok="${c.id}"`}>Pagar</button></li>`;

function catBars(xs, total) {
  const max = xs[0]?.[1] || 1;
  return xs.map(([k, v]) => `<div class="cat"><div class="row sp sm"><span><span class="dot" style="background:${colorCat(k)}"></span> ${esc(k)}</span><b>${money(v)} <small class="muted">${total ? Math.round((v / total) * 100) : 0}%</small></b></div>${bar((v / max) * 100, colorCat(k))}</div>`).join('');
}

// ---------- Día ----------
function diaHtml() {
  const f = sel; const xs = movsEntre(f, f); const g = gastosDe(xs); const tg = sum(g, (m) => m.monto);
  const ti = sum(ingresosDe(xs), (m) => m.monto); const gymDia = sum(bbEntre(f, f), (x) => x.monto);
  const lunes = L.inicioSemana(f); const tSem = sum(gastosDe(movsEntre(lunes, f)), (m) => m.monto);
  const tMes = sum(gastosDe(movsEntre(mesDe(f) + '-01', f)), (m) => m.monto);
  const cuentas = cuentasEntre(f, f);
  return `${navFecha(fechaLarga(f) + (f === hoy() ? ' · hoy' : ''), 1)}
  <div class="stats4">
    <div class="card stat"><span>Gastaste este día</span><b class="red">${money(tg)}</b><small>${g.length} ${g.length === 1 ? 'gasto' : 'gastos'}</small></div>
    <div class="card stat"><span>Entró este día</span><b class="green">${money(ti)}</b><small>${gymDia ? `+ el gym cobró ${money(gymDia)} (bruto)` : 'sin contar el gym'}</small></div>
    <div class="card stat"><span>Acumulado semana</span><b>${money(tSem)}</b><small>desde el lunes ${fecha(lunes)}</small></div>
    <div class="card stat"><span>Acumulado mes</span><b>${money(tMes)}</b><small>gastos del día a día</small></div>
  </div>
  <div class="grid2">
    <section class="card">
      <h2>Anotar gasto rápido</h2>
      <form id="f-rapido" class="stack">
        <div class="row g"><input name="monto" type="number" inputmode="decimal" min="0" step="any" placeholder="Monto" required class="big"><input name="detalle" placeholder="Detalle (ej: Coto, corte de pelo)"></div>
        <div class="chips">${catsGasto().map((c, i) => `<label class="pick"><input type="radio" name="categoria" value="${esc(c)}" ${i === 0 ? 'checked' : ''}><span style="--c:${colorCat(c)}">${esc(c)}</span></label>`).join('')}</div>
        <button class="btn primary">Guardar gasto del ${f === hoy() ? 'día' : fecha(f)}</button>
      </form>
    </section>
    <section class="card">
      <h2>Cuentas a pagar este día</h2>
      <ul class="list">${cuentas.map(cuentaLi).join('') || vacio('Nada para pagar este día.')}</ul>
      ${tg ? `<h3 class="muted up mt">En qué se fue</h3>${catBars(porCat(g), tg)}` : ''}
    </section>
  </div>
  <section class="card"><div class="row sp"><h2>Movimientos del día</h2><b>${money(ti - tg)}</b></div>
    <ul class="list movs">${conPagos(xs, pagosFijosEntre(f, f)) || vacio('Sin movimientos este día.')}</ul>${notaPagos(pagosFijosEntre(f, f))}</section>`;
}

// ---------- Semana ----------
function semanaHtml() {
  const lunes = L.inicioSemana(sel); const dom = addDias(lunes, 6); const dias = Array.from({ length: 7 }, (_, i) => addDias(lunes, i));
  const xs = movsEntre(lunes, dom); const g = gastosDe(xs); const tg = sum(g, (m) => m.monto);
  const ti = sum(ingresosDe(xs), (m) => m.monto); const gymSem = sum(bbEntre(lunes, dom), (x) => x.monto);
  const prev = sum(gastosDe(movsEntre(addDias(lunes, -7), addDias(lunes, -1))), (m) => m.monto);
  const porDia = dias.map((f) => ({ f, g: sum(gastosDe(movsEntre(f, f)), (m) => m.monto), cats: porCat(gastosDe(movsEntre(f, f))) }));
  const max = Math.max(...porDia.map((x) => x.g), 1); const cuentas = cuentasEntre(lunes, dom);
  const diff = prev ? Math.round(((tg - prev) / prev) * 100) : null;
  return `${navFecha(`${fecha(lunes)} – ${fecha(dom)}`, 7)}
  <div class="stats4">
    <div class="card stat"><span>Gastos de la semana</span><b class="red">${money(tg)}</b><small>${diff === null ? 'sin semana anterior para comparar' : `${diff > 0 ? '▲' : '▼'} ${Math.abs(diff)}% vs semana pasada`}</small></div>
    <div class="card stat"><span>Entró en la semana</span><b class="green">${money(ti)}</b><small>${gymSem ? `+ el gym cobró ${money(gymSem)} (bruto)` : 'sin contar el gym'}</small></div>
    <div class="card stat"><span>Promedio por día</span><b>${money(tg / 7)}</b><small>si seguís así: ${money((tg / 7) * 30)} / mes</small></div>
    <div class="card stat"><span>A pagar esta semana</span><b>${money(sum(cuentas, (c) => c.monto))}</b><small>${cuentas.length} cuentas</small></div>
  </div>
  <section class="card"><h2>Gasto por día</h2>
    <div class="barras">${porDia.map((x) => `<button class="barra ${x.f === hoy() ? 'hoy' : ''}" data-ir="${x.f}" aria-label="${fechaLarga(x.f)}: ${money(x.g)}">
      <small>${x.g ? money(x.g).replace('$', '') : ''}</small><span class="pila" style="height:${(x.g / max) * 100}%">${x.cats.map(([k, v]) => `<i style="flex:${v};background:${colorCat(k)}"></i>`).join('')}</span><b>${DIAS[parse(x.f).getDay()].slice(0, 3)}</b></button>`).join('')}</div>
    <p class="muted sm">Cada color es una categoría. Tocá un día para ver el detalle y editarlo.</p>
  </section>
  <div class="grid2">
    <section class="card"><h2>Por categoría</h2>${catBars(porCat(g), tg) || vacio('Sin gastos esta semana.')}</section>
    <section class="card"><h2>Cuentas a pagar</h2><ul class="list">${cuentas.map(cuentaLi).join('') || vacio('Nada para pagar esta semana.')}</ul></section>
  </div>
  <section class="card"><h2>Movimientos de la semana</h2><ul class="list movs">${conPagos(xs, pagosFijosEntre(lunes, dom), true) || vacio('Sin movimientos.')}</ul>${notaPagos(pagosFijosEntre(lunes, dom))}</section>`;
}

// ---------- Mes: estado de resultados ----------
function donut(parts, total) {
  let acc = 0;
  const segs = parts.filter(([, v]) => v > 0).map(([k, v]) => { const p = (v / total) * 100; const s = `<circle r="15.915" cx="21" cy="21" fill="none" stroke="${colorCat(k)}" stroke-width="6" stroke-dasharray="${p} ${100 - p}" stroke-dashoffset="${25 - acc}"><title>${esc(k)}: ${money(v)}</title></circle>`; acc += p; return s; }).join('');
  return `<svg viewBox="0 0 42 42" class="donut" role="img" aria-label="Gastos por sección"><circle r="15.915" cx="21" cy="21" fill="none" stroke="var(--surface-2)" stroke-width="6"/>${segs}
    <text x="21" y="20" text-anchor="middle" class="d1">${money(total)}</text><text x="21" y="25.5" text-anchor="middle" class="d2">gastado</text></svg>`;
}

function curva(mes) {
  const ini = mes + '-01'; const d0 = parse(ini); const n = new Date(d0.getFullYear(), d0.getMonth() + 1, 0).getDate();
  const R = L.resumenMes(mes); const fs = Array.from({ length: n }, (_, i) => addDias(ini, i)); const hasta = mes === mesDe(hoy()) ? parse(hoy()).getDate() : n;
  let ai = 0, ag = 0; const I = [], G = [];
  fs.forEach((f) => {
    ai += sum(ingresosDe(movsEntre(f, f)), (m) => m.monto) + sum(bbEntre(f, f), (x) => x.monto);
    ag += sum(gastosDe(movsEntre(f, f)), (m) => m.monto) + sum(S.fijosPagos.filter((p) => p.mes === mes && S.fijos.find((x) => x.id === p.fijo_id)?.dia_vto === parse(f).getDate()), (p) => p.monto);
    I.push(ai); G.push(ag);
  });
  // los fijos pagados sin día de vencimiento se suman al día 1
  const sinDia = sum(S.fijosPagos.filter((p) => p.mes === mes && !S.fijos.find((x) => x.id === p.fijo_id)?.dia_vto), (p) => p.monto);
  // costos del gym: fijos al día 1, el resto en su fecha
  const gym = R.gym; const fijosGym = gym.tFijos;
  for (let i = 0; i < G.length; i++) G[i] += sinDia + fijosGym + sum(gym.otros.filter((g) => g.fecha <= fs[i]), (g) => g.monto);
  const max = Math.max(...I, ...G, R.gastos, 1); const W = 600, H = 170;
  const pts = (A) => A.slice(0, hasta).map((v, i) => `${(i / (n - 1)) * W},${H - (v / max) * H}`).join(' ');
  return `<svg viewBox="0 -6 ${W} ${H + 12}" class="chart dos" role="img" aria-label="Ingresos y gastos acumulados del mes"><polyline points="${pts(I)}" class="pi"/><polyline points="${pts(G)}" class="pg"/></svg>
  <div class="row g sm"><span><span class="dot" style="background:var(--green)"></span> Entró acumulado (con cobros del gym)</span><span><span class="dot" style="background:var(--red)"></span> Salió acumulado (con costos del gym)</span></div>`;
}

function mesHtml() {
  const mes = mesDe(sel); const R = L.resumenMes(mes); const P = L.resumenMes(mesDe(addDias(mes + '-01', -1)));
  const g = gastosDe(R.movs); const cats = porCat(g);
  const fijosPag = R.fijosAct.filter((f) => R.pagadoFijo(f)).map((f) => [f.concepto, Number(R.pagadoFijo(f).monto ?? L.montoFijoMes(f, mes))]);
  const secciones = [...(R.fijosPagados ? [['Gastos fijos', R.fijosPagados]] : []), ...cats];
  const gano = R.resultado >= 0; const pctAhorro = R.ingresos ? Math.round((R.resultado / R.ingresos) * 100) : 0;
  const vs = (a, b) => (b ? `${a >= b ? '▲' : '▼'} ${Math.abs(Math.round(((a - b) / b) * 100))}% vs ${MESES[Number(mesDe(addDias(mes + '-01', -1)).slice(5)) - 1]}` : '');
  const pres = Number(S.perfil?.presupuesto_mes) || 0;
  return `${navFecha(mesLabel(mes), 'm')}
  <section class="card veredicto ${gano ? 'ok' : 'mal'}">
    <div><span class="up">${gano ? 'Mes ganado' : 'Mes en rojo'}</span><h2>${gano ? `Te quedó ${money(R.resultado)} a favor` : `Gastaste ${money(-R.resultado)} más de lo que entró`}</h2>
    <p class="sm">${!R.ingresos ? 'Todavía no registraste ingresos este mes.' : gano ? `Ahorraste el ${pctAhorro}% de lo que entró.` : `Saliste ${-pctAhorro}% por encima de lo que entró.`} ${R.aCobrar ? `Te faltan cobrar ${money(R.aCobrar)}.` : ''} ${R.aPagar ? `Quedan ${money(R.aPagar)} por pagar.` : ''}</p></div>
    <b class="huge">${gano ? '🏆' : '⚠️'}</b>
  </section>
  ${pres ? `<section class="card"><div class="row sp"><h2>Presupuesto del día a día</h2><span class="sm">${money(R.gastosVar)} de ${money(pres)}</span></div>${bar((R.gastosVar / pres) * 100, R.gastosVar > pres ? 'var(--red)' : 'var(--green)')}<p class="muted sm">${R.gastosVar > pres ? `Te pasaste ${money(R.gastosVar - pres)}.` : `Te quedan ${money(pres - R.gastosVar)} para el resto del mes.`}</p></section>` : ''}
  ${analisisHtml(mes)}
  <div class="grid2">
    <section class="card">
      <h2>Estado de resultados</h2>
      <table class="eerr">
        <tr class="h"><td>Ingresos</td><td class="green">${money(R.ingresos)}</td></tr>
        ${R.porFuente.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${money(v)}</td></tr>${k.startsWith('Gym neto') ? `<tr class="muted sub"><td>Cobros ${money(R.bb)} − costos del gym ${money(R.gym.total)}</td><td></td></tr>` : ''}`).join('') || '<tr><td class="muted">Sin ingresos</td><td></td></tr>'}
        <tr class="h"><td>Gastos fijos</td><td class="red">−${money(R.fijosPagados)}</td></tr>
        ${fijosPag.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${money(v)}</td></tr>`).join('')}
        ${R.fijosPend.length ? `<tr class="muted"><td>Sin pagar todavía (${R.fijosPend.length})</td><td>${money(sum(R.fijosPend, (f) => f.monto))}</td></tr>` : ''}
        <tr class="h"><td>Gastos del día a día</td><td class="red">−${money(R.gastosVar)}</td></tr>
        ${cats.map(([k, v]) => `<tr><td><span class="dot" style="background:${colorCat(k)}"></span> ${esc(k)}</td><td>${money(v)}</td></tr>`).join('')}
        <tr class="tot ${gano ? 'green' : 'red'}"><td>Resultado</td><td>${money(R.resultado)}</td></tr>
      </table>
      <p class="muted sm">${vs(R.ingresos, P.ingresos) ? `Ingresos ${vs(R.ingresos, P.ingresos)} · ` : ''}${vs(R.gastos, P.gastos) ? `Gastos ${vs(R.gastos, P.gastos)}` : ''}</p>
    </section>
    <section class="card">
      <div class="row sp"><h2>¿En qué se me fue?</h2><button class="btn sm ghost" id="b-pres">${pres ? 'Presupuesto: ' + money(pres) : 'Poner presupuesto'}</button></div>
      ${R.gastos ? `<div class="donut-w">${donut(secciones, R.gastos)}<div class="leyenda">${secciones.map(([k, v]) => `<div class="row sp sm"><span><span class="dot" style="background:${colorCat(k)}"></span> ${esc(k)}</span><b>${Math.round((v / R.gastos) * 100)}%</b></div>`).join('')}</div></div>` : vacio('Sin gastos este mes.')}
    </section>
  </div>
  <section class="card"><h2>Cómo viene el mes</h2>${curva(mes)}</section>
  <section class="card"><h2>Todos los movimientos de ${esc(mesLabel(mes))}</h2><ul class="list movs">${R.movs.map((m) => movLi(m, true)).join('') || vacio('Sin movimientos.')}</ul></section>`;
}

// ---------- Análisis de fin de mes ----------
function analisisHtml(mes) {
  const A = L.analisisMes(mes); const R = A.R;
  if (!R.gastosVar && !R.ingresos) return '';
  const pctTxt = (f) => (f.prom === null ? '<small class="muted">sin historial</small>' : f.prom === 0 ? '<small class="red">nuevo</small>' : `<small class="${f.pct > 15 ? 'red' : f.pct < -15 ? 'green' : 'muted'}">${f.pct > 0 ? '▲' : f.pct < 0 ? '▼' : '='} ${Math.abs(f.pct)}%</small>`);
  const concl = [];
  if (A.tasaAhorro !== null) concl.push(A.tasaAhorro >= 0.2 ? `✅ ${A.enCurso ? 'Vas a ahorrar' : 'Ahorraste'} el ${Math.round(A.tasaAhorro * 100)}% de lo que entró. Arriba del 20% es un mes sano.`
    : A.tasaAhorro >= 0 ? `⚠️ ${A.enCurso ? 'Vas a ahorrar' : 'Ahorraste'} solo el ${Math.round(A.tasaAhorro * 100)}% de lo que entró. La meta sana es 20% (${money(R.ingresos * 0.2)}).`
    : `🚨 ${A.enCurso ? `Contando los fijos que faltan, vas a gastar ${money(-(A.tasaAhorro * R.ingresos))}` : `Gastaste ${money(-R.resultado)}`} más de lo que entró. Esto no puede repetirse dos meses seguidos.`);
  if (R.fijosPend.length) { const fp = sum(R.fijosPend, (f) => f.monto); concl.push(`⏳ Ojo: todavía faltan pagar ${money(fp)} de gastos fijos. Con eso, el mes ${R.resultado - fp >= 0 ? `quedaría en ${money(R.resultado - fp)} a favor` : `quedaría ${money(fp - R.resultado)} en rojo`}.`); }
  A.deMas.slice(0, 3).forEach((f) => concl.push(f.prom ? `🔺 <b>${esc(f.k)}</b>: ${A.enCurso ? 'ya llevás' : 'gastaste'} ${money(f.v)} y tu promedio de un mes entero es ${money(f.prom)}. Son ${money(f.dif)} de más.` : `🔺 <b>${esc(f.k)}</b>: ${A.enCurso ? 'ya llevás' : 'gastaste'} ${money(f.v)} y en los meses anteriores no habías gastado nada acá.`));
  if (A.pesada) concl.push(`🍰 <b>${esc(A.pesada.k)}</b> se lleva el ${Math.round(A.pesada.share * 100)}% de tu gasto del día a día. Es la primera que hay que mirar.`);
  A.bajaste.slice(0, 2).forEach((f) => concl.push(`🟢 Bajaste <b>${esc(f.k)}</b> ${Math.abs(f.pct)}% contra tu promedio (${money(-f.dif)} menos). Bien ahí.`));
  if (A.pres) concl.push(A.proyVar > A.pres ? `📏 Tu presupuesto era ${money(A.pres)} y ${A.enCurso ? 'vas camino a' : 'terminaste en'} ${money(A.proyVar)}.` : `📏 Quedaste dentro del presupuesto (${money(A.proyVar)} de ${money(A.pres)}).`);
  const acciones = [];
  if (A.volverProm > 0) acciones.push(`Volver a tu promedio en ${A.deMas.slice(0, 3).map((f) => esc(f.k)).join(', ')}: ahorrás <b>${money(A.volverProm)}</b> por mes.`);
  if (A.recortar.length) acciones.push(`Recortar 20% en ${A.recortar.map((f) => esc(f.k)).join(', ')}: son <b>${money(A.ahorro20)}</b> por mes, <b>${money(A.ahorro20 * 12)}</b> en un año.`);
  if (!A.pres && R.gastosVar) acciones.push(`Ponete un presupuesto para el día a día. Con lo de este mes, un techo razonable sería ${money(Math.round((A.proyVar * 0.9) / 1000) * 1000)}.`);
  const sig = L.mesDe(addDias(mes + '-28', 7)); const deseosSig = sum((S.deseos || []).filter((d) => d.mes === sig && d.estado === 'pendiente'), (d) => Number(d.monto) || 0);
  if (deseosSig) acciones.push(`El mes que viene querés gastar ${money(deseosSig)} en tu lista de deseos. ${R.resultado >= deseosSig ? 'Con un resultado como este, te da.' : 'Con un resultado como este no te da: priorizá o pasá cosas.'}`);
  const max = Math.max(...A.filas.map((f) => Math.max(f.vp, f.prom || 0)), 1);
  return `<section class="card analisis">
    <div class="row sp"><h2>${A.enCurso ? `Cómo vas en ${esc(mesLabel(mes))}` : `Análisis de cierre · ${esc(mesLabel(mes))}`}</h2>${A.enCurso ? `<small class="muted">día ${A.diasPas} de ${A.diasMes} · se cierra el último día</small>` : ''}</div>
    ${A.previos ? '' : '<p class="muted sm">Todavía no hay meses anteriores para comparar. Desde el mes que viene te muestro si subiste o bajaste en cada categoría.</p>'}
    <ul class="concl">${concl.map((c) => `<li>${c}</li>`).join('')}</ul>
    ${acciones.length ? `<h3 class="up mt">En qué reducir</h3><ol class="acciones">${acciones.map((c) => `<li>${c}</li>`).join('')}</ol>` : ''}
    <h3 class="up mt">Categoría por categoría</h3>
    <div class="cmp">${A.filas.filter((f) => f.v || f.prom).map((f) => `<div class="cmp-f">
      <div class="row sp sm"><span><span class="dot" style="background:${colorCat(f.k)}"></span> ${esc(f.k)}${f.recortable ? '' : ' <small class="muted">· necesario</small>'}</span><span><b>${money(f.v)}</b> ${pctTxt(f)}</span></div>
      <div class="cmp-b"><span style="width:${(f.vp / max) * 100}%;background:${colorCat(f.k)}"></span>${f.prom !== null ? `<i style="left:${(f.prom / max) * 100}%" title="Promedio ${money(f.prom)}"></i>` : ''}</div>
      <small class="muted">${Math.round(f.share * 100)}% del gasto${f.prom !== null ? ` · promedio ${money(f.prom)}` : ''}${f.ant !== null ? ` · mes anterior ${money(f.ant)}` : ''}</small></div>`).join('')}</div>
    <p class="muted sm">La rayita negra es tu promedio de los meses anteriores.${A.enCurso ? ' Como el mes no terminó, lo que ves en rojo ya pasó tu promedio de un mes entero.' : ''}</p>
  </section>`;
}

// ---------- Fijos y cuentas ----------
// Mes que se está mirando en Cuentas (fijos, día a día y gym). Se navega hacia atrás y hacia adelante.
let mesCta = mesDe(hoy());
const mesMas = (mes, n) => { const d = parse(mes + '-01'); d.setMonth(d.getMonth() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
function cuentasHtml() {
  const mes = mesCta; const R = L.resumenMes(mes); const sync = (() => { try { return localStorage.getItem('il-bb-sync'); } catch { return null; } })();
  const ant = mesMas(mes, -1); const Ra = L.resumenMes(ant);
  const pend = S.movs.filter((m) => m.estado === 'pendiente').sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
  const futuro = mes > mesDe(hoy()); const pasado = mes < mesDe(hoy());
  const vars = gastosDe(R.movs); const tVar = sum(vars, (m) => m.monto);
  const nuevos = R.fijosAct.filter((f) => !L.fijoVigente(f, ant));
  const terminan = Ra.fijosAct.filter((f) => !L.fijoVigente(f, mes));
  const meses = Array.from({ length: 7 }, (_, i) => mesMas(mes, i - 3));
  return `<div class="mes-nav">
      <button class="btn sm ghost" data-cmes="-1" aria-label="Mes anterior">‹</button>
      <div class="mes-chips">${meses.map((m) => `<button class="mchip ${m === mes ? 'on' : ''} ${m === mesDe(hoy()) ? 'hoy' : ''}" data-cmesir="${m}">${MESES[Number(m.slice(5)) - 1].slice(0, 3)}<small>${m.slice(2, 4)}</small></button>`).join('')}</div>
      <button class="btn sm ghost" data-cmes="1" aria-label="Mes siguiente">›</button>
      ${mes !== mesDe(hoy()) ? '<button class="btn sm" data-cmesir="' + mesDe(hoy()) + '">Hoy</button>' : ''}
    </div>
    <h2 class="mes-tit">${esc(mesLabel(mes))} ${futuro ? '<small class="chip" style="--c:var(--blue, #2563EB)">planificado</small>' : pasado ? '<small class="chip" style="--c:var(--ink-3, #8A9AB0)">pasado · editable</small>' : '<small class="chip" style="--c:var(--orange, #FF6B2C)">este mes</small>'}</h2>
    <div class="stats4">
      <div class="card stat"><span>Fijos del mes</span><b>${money(R.totalFijos)}</b><small>${R.totalFijos === Ra.totalFijos ? 'igual que ' + MESES[Number(ant.slice(5)) - 1] : `${R.totalFijos > Ra.totalFijos ? '▲' : '▼'} ${money(Math.abs(R.totalFijos - Ra.totalFijos))} vs ${MESES[Number(ant.slice(5)) - 1]}`}</small></div>
      <div class="card stat"><span>Fijos pagados</span><b class="green">${money(R.fijosPagados)}</b><small>${R.fijosAct.length - R.fijosPend.length} de ${R.fijosAct.length} cubiertos</small></div>
      <div class="card stat"><span>Falta pagar</span><b class="${R.fijosPend.length ? 'red' : ''}">${money(sum(R.fijosPend, (f) => f.monto))}</b><small>${R.fijosPend.length} fijos</small></div>
      <div class="card stat"><span>Día a día</span><b>${money(tVar)}</b><small>${vars.length} gastos</small></div>
    </div>
    <div class="grid2">
    <section class="card">
      <div class="row sp"><h2>Gastos fijos</h2><button class="btn sm primary" id="b-fijo-new">+ Agregar${futuro || pasado ? ' desde ' + esc(MESES[Number(mes.slice(5)) - 1]) : ''}</button></div>
      ${nuevos.length || terminan.length ? `<p class="sm">${nuevos.length ? `🆕 Empiezan este mes: ${nuevos.map((f) => esc(f.concepto)).join(', ')}. ` : ''}${terminan.length ? `👋 Dejaron de estar: ${terminan.map((f) => esc(f.concepto)).join(', ')}.` : ''}</p>` : ''}
      <ul class="list">${[...R.fijosAct].sort((a, b) => (PRIO_ORD[a.prioridad || 'esencial'] - PRIO_ORD[b.prioridad || 'esencial']) || ((a.dia_vto || 99) - (b.dia_vto || 99))).map((f) => { const p = R.pagadoFijo(f); const mm = L.montoFijoMes(f, mes); const ma = L.fijoVigente(f, ant) ? L.montoFijoMes(f, ant) : null;
        const solo = (S.fijosMontos || []).some((x) => x.fijo_id === f.id && x.solo_mes && x.mes === mes);
        const cons = L.consumoFijo(f, mes); const queda = mm - cons; const cubierto = !p && cons > 0 && queda <= 0;
        const consHtml = cons > 0 ? `<span class="consumo"><span class="cbar"><i style="width:${Math.min(100, Math.round((cons / (mm || 1)) * 100))}%;${queda < 0 ? 'background:var(--red)' : ''}"></i></span><small class="${queda < 0 ? 'red' : 'muted'}">Llevás ${money(cons)} de ${money(mm)} · ${queda >= 0 ? `quedan ${money(queda)}` : `te pasaste ${money(-queda)}`}</small></span>` : '';
        return `<li class="fijo ${p || cubierto ? 'pago' : ''}"><span class="t">${esc(f.concepto)} <small class="chip prio-${f.prioridad || 'esencial'}">${PRIO_TXT[f.prioridad || 'esencial']}</small>${f.dia_vto ? ` <small class="muted">vence el ${f.dia_vto}</small>` : ''}${solo ? ' <small class="chip" style="--c:var(--amber)">solo este mes</small>' : ma !== null && ma !== mm ? ` <small class="${mm > ma ? 'red' : 'green'}">${mm > ma ? '▲' : '▼'} antes ${money(ma)}</small>` : ''}${consHtml}</span>
        <b>${money(p ? Number(p.monto) + cons : mm)}</b>
        ${futuro ? '' : cubierto ? '<span class="btn sm ok" aria-disabled="true">✓ Cubierto</span>' : `<button class="btn sm ${p ? 'ok' : ''}" data-fijo="${f.id}">${p ? '✓ Pagado' : cons > 0 ? 'Pagar resto' : 'Pagar'}</button>`}<button class="btn sm ghost" data-fijo-edit="${f.id}" aria-label="Editar ${esc(f.concepto)}">✎</button></li>`; }).join('') || vacio('Sin gastos fijos este mes. Agregá el primero.')}</ul>
      ${R.fijosAct.length ? (() => { const pag = sum(R.fijosAct, (f) => (R.pagadoFijo(f) ? Number(R.pagadoFijo(f).monto) : 0) + L.consumoFijo(f, mes)); const falta = sum(R.fijosPend, (f) => f.monto);
        const fp = (k) => sum(R.fijosPend.filter((f) => (f.prioridad || 'esencial') === k), (f) => f.monto);
        return `<div class="fijos-tot"><div><span>Ya pagaste</span><b class="green">${money(pag)}</b></div><div><span>Falta pagar</span><b class="${falta ? 'red' : 'green'}">${money(falta)}</b></div></div>
        <div class="fijos-prio"><div class="esencial"><span>Falta pagar esencial</span><b>${money(fp('esencial'))}</b><small>Lo que no puede esperar</small></div>
        <div><span>Deudas</span><b>${money(fp('deuda'))}</b></div><div><span>Deseos</span><b>${money(fp('deseo'))}</b></div></div>`; })() : ''}
      <p class="muted sm">Cada fijo se repite solo en los meses siguientes. Con ✎ cambiás el monto de este mes solo o de este mes en adelante, o lo das de baja.</p>
    </section>
    <section class="card">
      <div class="row sp"><h2>Gastos del día a día</h2><b>${money(tVar)}</b></div>
      <form id="f-var" class="row g wrap"><input name="monto" type="number" inputmode="decimal" min="0" step="any" placeholder="Monto" required><input name="detalle" placeholder="Detalle (ej: Coto)">
        <select name="categoria">${catsGasto().map((c) => `<option>${esc(c)}</option>`).join('')}</select>
        <input name="fecha" type="date" value="${mes === mesDe(hoy()) ? hoy() : mes + '-01'}" min="${mes}-01" max="${addDias(mesMas(mes, 1) + '-01', -1)}" required><button class="btn sm primary">Agregar</button></form>
      ${tVar ? `<div class="mt">${catBars(porCat(vars), tVar)}</div>` : ''}
      <ul class="list movs mt">${conPagos(R.movs.filter((m) => m.tipo === 'gasto'), pagosFijosEntre(mes + '-01', mes + '-31'), true) || vacio(futuro ? 'Podés anotar gastos que ya sabés que vas a tener.' : 'Sin gastos del día a día este mes.')}</ul>${notaPagos(pagosFijosEntre(mes + '-01', mes + '-31'))}
    </section>
  </div>
  ${futuro ? '' : presupuestoHtml(R, mes)}
  <section class="card">
    <h2>Pendientes de pagar o cobrar</h2>
    <ul class="list movs">${pend.map((m) => movLi(m, true)).join('') || vacio('Nada pendiente de pagar ni cobrar.')}</ul>
  </section>
  <section class="card">
    <h2>Categorías de gastos</h2>
    <p class="muted sm">Son las secciones en las que se divide tu plata. Agregá, renombrá o borrá las que quieras (separadas por coma).</p>
    <form id="f-cats" class="row g"><input name="c" value="${esc(catsGasto().join(', '))}"><button class="btn sm primary">Guardar</button></form>
    <div class="chips mt">${catsGasto().map((c) => `<span class="chip" style="--c:${colorCat(c)}">${esc(c)}</span>`).join('')}</div>
  </section>
  ${gymHtml(sync)}`;
}

// ---------- Gym: cobros de Base Bambino menos costos del gym = lo que te queda ----------

function gymHtml(sync) {
  const mes = mesCta; const R = L.resumenMes(mes); const G = L.costosGym(mes, true);
  const vig = S.gymFijos.filter((f) => L.fijoGymVigente(f, mes));
  return `<section class="card" id="gym">
    <h2>Gym: lo que te queda (neto) · ${esc(mesLabel(mes))}</h2>
    <p class="sm">${S.bbUser ? `Base Bambino conectado como ${esc(S.bbUser.email)}. ${sync ? 'Última actualización: ' + new Date(sync).toLocaleString('es-AR') + '.' : ''}` : 'Base Bambino no está conectado. Entrá con tu usuario para traer los cobros solos. No se modifica nada allá.'}</p>
    <div class="row g">${S.bbUser ? '<button class="btn sm" id="bb-sync">Actualizar ahora</button><button class="btn sm ghost" id="bb-out">Desconectar</button>' : '<button class="btn sm primary" id="bb-in">Conectar Base Bambino</button>'}</div>
    <table class="eerr mt">
      <tr class="h"><td>Cobros del gym <small class="muted">(Base Bambino)</small></td><td class="green">${money(R.bb)}</td></tr>
      <tr class="h"><td>Costos fijos del gym</td><td class="red">−${money(G.tFijos)}</td></tr>
      ${G.fijos.map((x) => `<tr><td>${esc(x.f.concepto)}${x.ajuste ? ' <small class="muted">(ajustado este mes)</small>' : ''}</td><td>${money(x.monto)}</td></tr>`).join('')}
      <tr class="h"><td>Otros gastos del gym</td><td class="red">−${money(G.tOtros)}</td></tr>
      <tr class="tot ${R.bb - G.total >= 0 ? 'green' : 'red'}"><td>Neto del gym</td><td>${money(R.bb - G.total)}</td></tr>
    </table>
    <p class="muted sm">Este neto es lo que entra como ingreso en tu estado de resultados del mes. Base Bambino solo tiene los cobros, así que los costos del gym se cargan acá.</p>
  </section>
  <div class="grid2">
    <section class="card">
      <div class="row sp"><h2>Costos fijos del gym</h2><button class="btn sm primary" id="b-gf-new">+ Agregar</button></div>
      <p class="muted sm">Alquiler, sueldos, luz, internet, sistema… Se descuentan solos cada mes. Si un mes fue distinto, tocá "Este mes".</p>
      <ul class="list">${vig.map((f) => { const x = G.fijos.find((y) => y.f.id === f.id);
        return `<li><span class="t">${esc(f.concepto)}${x?.ajuste ? ` <small class="muted">este mes ${money(x.monto)}</small>` : ''}</span><b>${money(f.monto)}</b>
        <button class="btn sm" data-gf-mes="${f.id}">Este mes</button><button class="btn sm ghost" data-gf-ed="${f.id}" aria-label="Editar ${esc(f.concepto)}">✎</button></li>`; }).join('') || vacio('Sin costos fijos cargados. Agregá el alquiler, sueldos y servicios del gym.')}</ul>
    </section>
    <section class="card">
      <h2>Otros gastos del gym · ${esc(mesLabel(mes))}</h2>
      <form id="f-gg" class="row g wrap"><input name="concepto" placeholder="Ej: equipamiento, limpieza, arreglo" required><input name="monto" type="number" inputmode="decimal" min="0" step="any" placeholder="Monto" required><input name="fecha" type="date" value="${mes === mesDe(hoy()) ? hoy() : mes + '-01'}" required><button class="btn sm primary">Agregar</button></form>
      <ul class="list mt">${G.otros.map((g) => `<li><span class="muted sm">${fecha(g.fecha)}</span><span class="t">${esc(g.concepto)}</span><b>${money(g.monto)}</b><button class="btn sm ghost" data-gg-ed="${g.id}" aria-label="Editar">✎</button></li>`).join('') || vacio('Sin otros gastos del gym este mes.')}</ul>
    </section>
  </div>`;
}

function editarGymFijo(f, rerender) {
  modal(f ? 'Editar costo fijo del gym' : 'Nuevo costo fijo del gym', `<form id="f-gf" class="stack">
    <label>Concepto<input name="concepto" value="${esc(f?.concepto || '')}" placeholder="Ej: alquiler, sueldo profe, luz" required></label>
    <div class="row g"><label>Monto por mes<input name="monto" type="number" inputmode="decimal" min="0" step="any" value="${f?.monto ?? ''}" required></label>
    <label>Desde<input name="desde" type="month" value="${f?.desde || mesDe(hoy())}"></label></div>
    <p class="muted sm">Si cambia el monto (por ejemplo, aumenta el alquiler), editalo acá: se aplica a todos los meses. Para un solo mes usá "Este mes".</p>
    <div class="row sp"><button class="btn primary">Guardar</button>${f ? '<button type="button" class="btn ghost red" id="b-gf-baja">Dar de baja</button>' : ''}</div></form>`, (md) => {
    const form = md.querySelector('#f-gf');
    form.onsubmit = async (e) => {
      e.preventDefault();
      const row = { concepto: form.concepto.value.trim(), monto: Number(form.monto.value), desde: form.desde.value || null };
      const r = f ? await sb.from('gym_fijos').update(row).eq('id', f.id).select().single() : await sb.from('gym_fijos').insert({ ...row, orden: S.gymFijos.length }).select().single();
      if (r.error) return toast(errorMsg(r.error), true);
      if (f) Object.assign(f, row); else S.gymFijos.push(r.data);
      cerrarModal(); toast('Guardado'); rerender();
    };
    const baja = md.querySelector('#b-gf-baja');
    if (baja) baja.onclick = async () => {
      if (baja.dataset.armed !== '1') { baja.dataset.armed = '1'; baja.textContent = '¿Seguro? Deja de contar desde el mes que viene'; return; }
      const hasta = mesDe(hoy());
      const r = await sb.from('gym_fijos').update({ hasta }).eq('id', f.id);
      if (r.error) return toast(errorMsg(r.error), true);
      f.hasta = hasta; cerrarModal(); toast('Dado de baja. Los meses anteriores no cambian'); rerender();
    };
  });
}

function ajustarGymMes(f, mes, rerender) {
  const aj = S.gymGastos.find((g) => g.fijo_id === f.id && mesDe(g.fecha) === mes);
  modal(`${f.concepto} · ${mesLabel(mes)}`, `<form id="f-ga" class="stack">
    <label>¿Cuánto fue este mes?<input name="monto" type="number" inputmode="decimal" min="0" step="any" value="${aj ? aj.monto : f.monto}" required></label>
    <p class="muted sm">Solo cambia ${esc(mesLabel(mes))}. El resto de los meses sigue en ${money(f.monto)}.</p>
    <div class="row sp"><button class="btn primary">Guardar</button>${aj ? '<button type="button" class="btn ghost" id="b-ga-reset">Volver al monto normal</button>' : ''}</div></form>`, (md) => {
    md.querySelector('#f-ga').onsubmit = async (e) => {
      e.preventDefault(); const monto = Number(e.target.monto.value);
      const r = aj ? await sb.from('gym_gastos').update({ monto }).eq('id', aj.id).select().single()
        : await sb.from('gym_gastos').insert({ fijo_id: f.id, concepto: f.concepto, monto, fecha: mes + '-01' }).select().single();
      if (r.error) return toast(errorMsg(r.error), true);
      if (aj) aj.monto = monto; else S.gymGastos.unshift(r.data);
      cerrarModal(); rerender();
    };
    const rs = md.querySelector('#b-ga-reset');
    if (rs) rs.onclick = async () => {
      const r = await sb.from('gym_gastos').delete().eq('id', aj.id);
      if (r.error) return toast(errorMsg(r.error), true);
      S.gymGastos = S.gymGastos.filter((x) => x.id !== aj.id); cerrarModal(); rerender();
    };
  });
}

function editarGymGasto(g, rerender) {
  modal('Editar gasto del gym', `<form id="f-ge" class="stack">
    <label>Concepto<input name="concepto" value="${esc(g.concepto)}" required></label>
    <div class="row g"><label>Monto<input name="monto" type="number" inputmode="decimal" min="0" step="any" value="${g.monto}" required></label><label>Día<input name="fecha" type="date" value="${g.fecha}" required></label></div>
    <div class="row sp"><button class="btn primary">Guardar</button><button type="button" class="btn ghost red" id="b-ge-del">Borrar</button></div></form>`, (md) => {
    const form = md.querySelector('#f-ge');
    form.onsubmit = async (e) => {
      e.preventDefault(); const row = { concepto: form.concepto.value.trim(), monto: Number(form.monto.value), fecha: form.fecha.value };
      const r = await sb.from('gym_gastos').update(row).eq('id', g.id);
      if (r.error) return toast(errorMsg(r.error), true);
      Object.assign(g, row); cerrarModal(); rerender();
    };
    const del = md.querySelector('#b-ge-del');
    del.onclick = async () => {
      if (del.dataset.armed !== '1') { del.dataset.armed = '1'; del.textContent = '¿Seguro? Tocá de nuevo'; return; }
      const r = await sb.from('gym_gastos').delete().eq('id', g.id);
      if (r.error) return toast(errorMsg(r.error), true);
      S.gymGastos = S.gymGastos.filter((x) => x.id !== g.id); cerrarModal(); rerender();
    };
  });
}

// ---------- Presupuesto vs real: cada fijo es un presupuesto; lo real = lo pagado + los gastos del día atados ----------
function presupuestoHtml(R, mes) {
  const filas = R.fijosAct.map((f) => { const pres = L.montoFijoMes(f, mes); const p = R.pagadoFijo(f); const cons = L.consumoFijo(f, mes);
    const real = (p ? Number(p.monto) : 0) + cons; const pct = pres > 0 ? real / pres : (real > 0 ? 2 : 0);
    const est = real > pres ? ['red', `Te pasaste ${money(real - pres)}`] : pct >= 0.85 && !p ? ['amber', `Cerca del límite · quedan ${money(pres - real)}`] : real === 0 ? ['muted', 'Todavía sin pagar'] : ['green', real < pres ? `OK · ${p ? 'ahorraste' : 'quedan'} ${money(pres - real)}` : 'OK · justo'];
    return { f, pres, real, pct, est }; }).sort((a, b) => (b.real - b.pres) - (a.real - a.pres));
  const fuera = R.movs.filter((m) => m.tipo === 'gasto' && m.estado === 'hecho' && !m.fijo_id);
  const tPres = sum(filas, (x) => x.pres); const tReal = sum(filas, (x) => x.real); const tFuera = sum(fuera, (m) => m.monto);
  const pasados = filas.filter((x) => x.real > x.pres);
  const col = (c) => (c === 'red' ? 'var(--red)' : c === 'amber' ? 'var(--amber)' : c === 'green' ? 'var(--green)' : 'var(--ink-3, #8A9AB0)');
  const concl = [];
  if (pasados.length) concl.push(`🔴 Te pasaste en ${pasados.length === 1 ? esc(pasados[0].f.concepto) : pasados.length + ' fijos'} por ${money(sum(pasados, (x) => x.real - x.pres))} en total.`);
  else if (tReal) concl.push('🟢 Ningún fijo se pasó de lo presupuestado.');
  if (tFuera) concl.push(`🟡 Gastaste ${money(tFuera)} fuera de presupuesto (gastos del día que no descuentan de ningún fijo). ${tPres ? `Es el ${Math.round((tFuera / tPres) * 100)}% de tus fijos.` : ''}`);
  concl.push(`Total: presupuestaste ${money(tPres)} y llevás ${money(tReal + tFuera)} gastados (${money(tReal)} dentro de fijos + ${money(tFuera)} fuera).`);
  return `<section class="card ppto">
    <div class="row sp"><h2>Presupuesto vs real</h2><b class="${tReal + tFuera > tPres ? 'red' : ''}">${money(tReal + tFuera)} <small class="muted">de ${money(tPres)}</small></b></div>
    <div class="analisis-concl">${concl.map((c) => `<p class="sm">${c}</p>`).join('')}</div>
    <ul class="list">${filas.map((x) => `<li><span class="t">${esc(x.f.concepto)}<span class="consumo"><span class="cbar"><i style="width:${Math.min(100, Math.round(x.pct * 100))}%;background:${col(x.est[0])}"></i></span><small style="color:${col(x.est[0])}">${x.est[1]}</small></span></span><b>${money(x.real)} <small class="muted">/ ${money(x.pres)}</small></b></li>`).join('') || vacio('Sin gastos fijos este mes.')}</ul>
    ${fuera.length ? `<h3 class="mt">Fuera de presupuesto <small class="muted">${money(tFuera)}</small></h3><div>${catBars(porCat(fuera), tFuera)}</div>` : ''}
  </section>`;
}

// ---------- Editor de movimientos ----------
function editarMov(m, tipo, rerender) {
  const t = m?.tipo || tipo; const existe = !!m?.id; const cats = t === 'gasto' ? catsGasto() : CAT_INGRESO;
  const catAct = m?.categoria || cats[0];
  modal(existe ? 'Editar movimiento' : t === 'gasto' ? 'Nuevo gasto' : 'Nuevo ingreso', `<form id="f-m" class="stack">
    <div class="seg"><button type="button" data-t="gasto" class="${t === 'gasto' ? 'on' : ''}">Gasto</button><button type="button" data-t="ingreso" class="${t === 'ingreso' ? 'on' : ''}">Ingreso</button></div>
    <div class="row g"><label>Monto<input name="monto" type="number" inputmode="decimal" min="0" step="any" value="${m?.monto ?? ''}" required class="big"></label><label>Día<input name="fecha" type="date" value="${m?.fecha || sel}" required></label></div>
    <label>Detalle<input name="detalle" value="${esc(m?.detalle || '')}" placeholder="${t === 'gasto' ? 'Ej: Coto, corte de pelo, Uber al centro' : 'Ej: clase particular de Juan'}"></label>
    <label>Categoría<input name="categoria" list="dl-cats" value="${esc(catAct)}" required></label>
    <datalist id="dl-cats">${[...new Set([...cats, ...S.movs.filter((x) => x.tipo === t).map((x) => x.categoria).filter(Boolean)])].map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
    ${t === 'gasto' ? `<label>Descuenta del gasto fijo<select name="fijo"><option value="">Ninguno (gasto suelto)</option></select><small class="muted">Si el nombre coincide con un fijo (ej: Comida → Comida MES) lo elijo solo. Podés cambiarlo.</small></label>` : ''}
    <div class="row g"><label>Medio<select name="medio">${['Transferencia', 'Efectivo', 'Tarjeta', 'Mercado Pago'].map((x) => `<option ${x === m?.medio ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
    <label>Estado<select name="estado"><option value="hecho">${t === 'gasto' ? 'Pagado' : 'Cobrado'}</option><option value="pendiente" ${m?.estado === 'pendiente' ? 'selected' : ''}>${t === 'gasto' ? 'A pagar' : 'A cobrar'}</option></select></label></div>
    <div class="row sp"><button class="btn primary">Guardar</button>${existe ? '<button type="button" class="btn ghost red" id="b-mdel">Borrar</button>' : ''}</div></form>`, (md) => {
    const f = md.querySelector('#f-m');
    let tocado = existe && !!m?.fijo_id;
    const llenarFijos = () => { if (!f.fijo) return; const mes = mesDe(f.fecha.value || hoy()); const act = f.fijo.value || m?.fijo_id || '';
      const fs = S.fijos.filter((x) => L.fijoVigente(x, mes) || x.id === m?.fijo_id);
      f.fijo.innerHTML = '<option value="">Ninguno (gasto suelto)</option>' + fs.map((x) => `<option value="${x.id}">${esc(x.concepto)}</option>`).join('');
      f.fijo.value = tocado ? (fs.some((x) => x.id === act) ? act : '') : (L.fijoSugerido(f.detalle.value, f.categoria.value, f.fecha.value)?.id || ''); };
    if (f.fijo) { llenarFijos(); f.fijo.onchange = () => { tocado = true; }; f.detalle.oninput = llenarFijos; f.categoria.oninput = llenarFijos; f.fecha.onchange = llenarFijos; }
    md.querySelectorAll('[data-t]').forEach((b) => b.onclick = () => {
      if (b.dataset.t === t) return;
      editarMov({ ...(m || {}), tipo: b.dataset.t, monto: f.monto.value, fecha: f.fecha.value, detalle: f.detalle.value, categoria: '', estado: f.estado.value }, b.dataset.t, rerender);
    });
    f.onsubmit = async (e) => {
      e.preventDefault();
      const row = { tipo: t, monto: Number(f.monto.value), fecha: f.fecha.value, detalle: f.detalle.value.trim() || null, categoria: f.categoria.value.trim() || 'Otros', medio: f.medio.value, estado: f.estado.value, fijo_id: (t === 'gasto' && f.fijo?.value) || null };
      if (!(row.monto > 0)) return toast('Poné un monto', true);
      const orig = existe && S.movs.find((x) => x.id === m.id);
      const r = orig ? await sb.from('movimientos').update(row).eq('id', orig.id).select().single() : await sb.from('movimientos').insert(row).select().single();
      if (r.error) return toast(errorMsg(r.error), true);
      if (orig) Object.assign(orig, row); else S.movs.unshift(r.data);
      S.movs.sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
      await revisarAutomaticos(); cerrarModal(); toast(orig ? 'Actualizado' : `${t === 'gasto' ? 'Gasto' : 'Ingreso'} guardado. +2 XP`); rerender();
    };
    const del = md.querySelector('#b-mdel');
    if (del) del.onclick = async () => {
      if (del.dataset.armed !== '1') { del.dataset.armed = '1'; del.textContent = '¿Seguro? Tocá de nuevo'; return; }
      const r = await sb.from('movimientos').delete().eq('id', m.id);
      if (r.error) return toast(errorMsg(r.error), true);
      S.movs = S.movs.filter((x) => x.id !== m.id); cerrarModal(); rerender();
    };
  });
}

async function pagarFijo(f, mes, rerender) {
  modal(`Pagar ${f.concepto}`, `<form id="f-fp" class="stack"><label>${L.consumoFijo(f, mes) > 0 ? `<p class="muted sm">Ya gastaste ${money(L.consumoFijo(f, mes))} del día a día en esto. Poné solo lo que pagás ahora.</p>` : ''}<label>Monto pagado en ${esc(mesLabel(mes))}<input name="monto" type="number" inputmode="decimal" value="${Math.max(0, L.montoFijoMes(f, mes) - L.consumoFijo(f, mes))}" required></label><button class="btn primary">Marcar pagado</button></form>`, (m) => {
    m.querySelector('#f-fp').onsubmit = async (e) => {
      e.preventDefault();
      const r = await sb.from('fijos_pagos').insert({ fijo_id: f.id, mes, monto: Number(e.target.monto.value), pagado_en: hoy(), pagado_ts: new Date().toISOString() }).select().single();
      if (r.error) return toast(errorMsg(r.error), true);
      S.fijosPagos.push(r.data); cerrarModal(); toast('Pagado. +5 XP'); rerender();
    };
  });
}

export function abrirMes(mes) { tab = 'mes'; sel = mes + '-01'; }

export function mount(v, rerender) {
  const on = (s, fn) => v.querySelectorAll(s).forEach((b) => b.onclick = () => fn(b));
  on('[data-tab]', (b) => { tab = b.dataset.tab; rerender(); });
  on('#b-exp', () => abrirExportar());
  if (tab === 'deseos') Deseos.mount(v, rerender);
  if (tab === 'calendario') Ag.mount(v, 'plata', AGC, rerender);
  on('[data-nav]', (b) => { const n = b.dataset.nav;
    if (n.endsWith('m')) { const d = parse(mesDe(sel) + '-01'); d.setMonth(d.getMonth() + (n.startsWith('-') ? -1 : 1)); sel = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; }
    else sel = addDias(sel, Number(n)); rerender(); });
  on('[data-hoy]', () => { sel = hoy(); rerender(); });
  on('[data-ir]', (b) => { sel = b.dataset.ir; tab = 'dia'; rerender(); window.scrollTo(0, 0); });
  on('[data-nuevo]', (b) => editarMov(null, b.dataset.nuevo, rerender));
  on('[data-edm]', (b) => editarMov(S.movs.find((x) => x.id === b.dataset.edm), null, rerender));
  on('[data-ok]', async (b) => {
    const r = await sb.from('movimientos').update({ estado: 'hecho' }).eq('id', b.dataset.ok);
    if (r.error) return toast(errorMsg(r.error), true);
    S.movs.find((m) => m.id === b.dataset.ok).estado = 'hecho'; toast('Listo'); rerender();
  });
  on('[data-pagafijo]', (b) => pagarFijo(S.fijos.find((x) => x.id === b.dataset.pagafijo), b.dataset.mes, rerender));
  const fr = v.querySelector('#f-rapido'); if (fr) fr.onsubmit = async (e) => {
    e.preventDefault();
    const row = { tipo: 'gasto', monto: Number(fr.monto.value), categoria: fr.categoria.value, detalle: fr.detalle.value.trim() || null, fecha: sel, medio: 'Efectivo', estado: 'hecho' };
    row.fijo_id = L.fijoSugerido(row.detalle, row.categoria, row.fecha)?.id || null;
    if (!(row.monto > 0)) return toast('Poné un monto', true);
    const r = await sb.from('movimientos').insert(row).select().single();
    if (r.error) return toast(errorMsg(r.error), true);
    S.movs.unshift(r.data); S.movs.sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
    await revisarAutomaticos(); toast(`−${money(row.monto)} en ${row.categoria}${row.fijo_id ? ' · descontado de ' + S.fijos.find((x) => x.id === row.fijo_id).concepto : ''}. +2 XP`); rerender();
  };
  on('#b-pres', () => modal('Presupuesto mensual', `<form id="f-pr" class="stack"><label>¿Cuánto querés gastar como máximo en el día a día por mes? (sin contar fijos)<input name="p" type="number" inputmode="decimal" min="0" value="${S.perfil?.presupuesto_mes ?? ''}"></label>
    <p class="muted sm">Dejalo vacío para no usar presupuesto.</p><button class="btn primary">Guardar</button></form>`, (m) => {
    m.querySelector('#f-pr').onsubmit = async (e) => { e.preventDefault(); const val = e.target.p.value ? Number(e.target.p.value) : null;
      const r = await sb.from('perfil').update({ presupuesto_mes: val }).eq('user_id', S.user.id); if (r.error) return toast(errorMsg(r.error), true);
      S.perfil.presupuesto_mes = val; cerrarModal(); rerender(); }; }));
  const fc = v.querySelector('#f-cats'); if (fc) fc.onsubmit = async (e) => {
    e.preventDefault(); const xs = [...new Set(fc.c.value.split(',').map((s) => s.trim()).filter(Boolean))];
    if (!xs.length) return toast('Dejá al menos una categoría', true);
    const r = await sb.from('perfil').update({ categorias_gasto: xs }).eq('user_id', S.user.id);
    if (r.error) return toast(errorMsg(r.error), true); S.perfil.categorias_gasto = xs; toast('Categorías guardadas'); rerender();
  };
  on('[data-fijo]', async (b) => {
    const f = S.fijos.find((x) => x.id === b.dataset.fijo); const mes = mesCta;
    const p = S.fijosPagos.find((x) => x.fijo_id === f.id && x.mes === mes);
    if (!p) return pagarFijo(f, mes, rerender);
    const r = await sb.from('fijos_pagos').delete().eq('id', p.id);
    if (r.error) return toast(errorMsg(r.error), true);
    S.fijosPagos = S.fijosPagos.filter((x) => x.id !== p.id); rerender();
  });
  // Editor de un fijo mirando un mes: el monto se cambia solo para ese mes o de ese mes en adelante
  const editarFijo = (f) => { const mes = mesCta; const nm = MESES[Number(mes.slice(5)) - 1]; const pago = f && S.fijosPagos.find((x) => x.fijo_id === f.id && x.mes === mes);
    const actual = f ? L.montoFijoMes(f, mes) : '';
    modal(f ? `${f.concepto} · ${mesLabel(mes)}` : `Nuevo gasto fijo desde ${mesLabel(mes)}`, `<form id="f-fe" class="stack">
      <label>Concepto<input name="concepto" value="${esc(f?.concepto || '')}" placeholder="Ej: Internet, monotributo, alquiler" required></label>
      <div class="row g"><label>Monto${f ? ' en ' + esc(nm) : ' por mes'}<input name="monto" type="number" inputmode="decimal" min="0" step="any" value="${pago?.monto ?? actual}" required></label>
      <label>Día de vencimiento<input name="dia_vto" type="number" inputmode="numeric" min="1" max="31" value="${f?.dia_vto ?? ''}" placeholder="1 a 31"></label></div>
      <div class="seg">${Object.entries(PRIO_TXT).map(([k, t]) => `<label class="pick"><input type="radio" name="prio" value="${k}" ${(f?.prioridad || 'esencial') === k ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div>
      ${f ? `<div class="seg"><label class="pick"><input type="radio" name="alc" value="adelante" checked><span>De ${esc(nm)} en adelante</span></label><label class="pick"><input type="radio" name="alc" value="solo"><span>Solo ${esc(nm)}</span></label></div>
      <p class="muted sm">Los meses anteriores no cambian.${pago ? ` Este mes ya está pagado: también se corrige lo que pagaste.` : ''}</p>` : '<p class="muted sm">Se repite todos los meses desde este. Con el día de vencimiento te aviso en Hoy, en Plata y en el mail de las 7 AM.</p>'}
      <div class="row sp"><button class="btn primary">Guardar</button>${f ? `<button type="button" class="btn ghost red" id="b-fe-del">Dar de baja desde ${esc(nm)}</button>` : ''}</div></form>`, (m) => {
    const form = m.querySelector('#f-fe');
    form.onsubmit = async (e) => {
      e.preventDefault();
      const monto = Number(form.monto.value); const base = { concepto: form.concepto.value.trim(), dia_vto: form.dia_vto.value ? Number(form.dia_vto.value) : null, prioridad: form.prio.value || 'esencial' };
      if (base.dia_vto !== null && (base.dia_vto < 1 || base.dia_vto > 31)) return toast('El día tiene que ser entre 1 y 31', true);
      if (!f) {
        const r = await sb.from('gastos_fijos').insert({ ...base, monto, desde: mes, orden: S.fijos.length }).select().single();
        if (r.error) return toast(errorMsg(r.error), true);
        S.fijos.push(r.data); cerrarModal(); toast(`Agregado desde ${mesLabel(mes)}`); return rerender();
      }
      const r = await sb.from('gastos_fijos').update(base).eq('id', f.id);
      if (r.error) return toast(errorMsg(r.error), true); Object.assign(f, base);
      const solo = form.alc.value === 'solo';
      if (monto !== actual || solo) {
        // si el cambio es "de acá en adelante" y este mes es el primero del fijo, cambio el monto base
        if (!solo && (!f.desde || mes <= f.desde) && !(S.fijosMontos || []).some((x) => x.fijo_id === f.id && !x.solo_mes && x.mes <= mes)) {
          const u = await sb.from('gastos_fijos').update({ monto }).eq('id', f.id); if (u.error) return toast(errorMsg(u.error), true); f.monto = monto;
        } else {
          const u = await sb.from('fijos_montos').upsert({ fijo_id: f.id, mes, monto, solo_mes: solo }, { onConflict: 'fijo_id,mes,solo_mes' }).select().single();
          if (u.error) return toast(errorMsg(u.error), true);
          S.fijosMontos = (S.fijosMontos || []).filter((x) => !(x.fijo_id === f.id && x.mes === mes && x.solo_mes === solo)); S.fijosMontos.push(u.data);
        }
        if (!solo) { // un cambio "en adelante" pisa el "solo este mes" de ese mismo mes
          const viejo = (S.fijosMontos || []).find((x) => x.fijo_id === f.id && x.mes === mes && x.solo_mes);
          if (viejo) { await sb.from('fijos_montos').delete().eq('id', viejo.id); S.fijosMontos = S.fijosMontos.filter((x) => x.id !== viejo.id); }
        }
      }
      if (pago && Number(pago.monto) !== monto) { const u = await sb.from('fijos_pagos').update({ monto }).eq('id', pago.id); if (u.error) return toast(errorMsg(u.error), true); pago.monto = monto; }
      cerrarModal(); toast(solo ? `Cambiado solo en ${mesLabel(mes)}` : `Actualizado desde ${mesLabel(mes)}`); rerender();
    };
    const del = m.querySelector('#b-fe-del');
    if (del) del.onclick = async () => {
      if (del.dataset.armed !== '1') { del.dataset.armed = '1'; del.textContent = `¿Seguro? Deja de contar desde ${nm}`; return; }
      const hasta = mesMas(mes, -1);
      const r = await sb.from('gastos_fijos').update({ hasta }).eq('id', f.id);
      if (r.error) return toast(errorMsg(r.error), true);
      f.hasta = hasta; cerrarModal(); toast(`Dado de baja desde ${mesLabel(mes)}. Los meses anteriores quedan igual`); rerender();
    };
  }); };
  on('#b-fijo-new', () => editarFijo());
  on('[data-cmes]', (b) => { mesCta = mesMas(mesCta, Number(b.dataset.cmes)); rerender(); });
  on('[data-cmesir]', (b) => { mesCta = b.dataset.cmesir; rerender(); });
  const fv = v.querySelector('#f-var'); if (fv) fv.onsubmit = async (e) => {
    e.preventDefault();
    const row = { tipo: 'gasto', monto: Number(fv.monto.value), detalle: fv.detalle.value.trim() || null, categoria: fv.categoria.value, fecha: fv.fecha.value, medio: 'Efectivo', estado: 'hecho' };
    row.fijo_id = L.fijoSugerido(row.detalle, row.categoria, row.fecha)?.id || null;
    if (!(row.monto > 0)) return toast('Poné un monto', true);
    const r = await sb.from('movimientos').insert(row).select().single();
    if (r.error) return toast(errorMsg(r.error), true);
    S.movs.unshift(r.data); S.movs.sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
    await revisarAutomaticos(); toast(`−${money(row.monto)} en ${row.categoria}${row.fijo_id ? ' · descontado de ' + S.fijos.find((x) => x.id === row.fijo_id).concepto : ''}`); rerender();
  };
  on('#b-gf-new', () => editarGymFijo(null, rerender));
  on('[data-gf-ed]', (b) => editarGymFijo(S.gymFijos.find((x) => x.id === b.dataset.gfEd), rerender));
  on('[data-gf-mes]', (b) => ajustarGymMes(S.gymFijos.find((x) => x.id === b.dataset.gfMes), mesCta, rerender));
  on('[data-gg-ed]', (b) => editarGymGasto(S.gymGastos.find((x) => x.id === b.dataset.ggEd), rerender));
  const fgg = v.querySelector('#f-gg'); if (fgg) fgg.onsubmit = async (e) => {
    e.preventDefault(); const row = { concepto: fgg.concepto.value.trim(), monto: Number(fgg.monto.value), fecha: fgg.fecha.value };
    if (!(row.monto > 0)) return toast('Poné un monto', true);
    const r = await sb.from('gym_gastos').insert(row).select().single();
    if (r.error) return toast(errorMsg(r.error), true);
    S.gymGastos.unshift(r.data); toast('Gasto del gym anotado'); rerender();
  };
  on('[data-fijo-edit]', (b) => editarFijo(S.fijos.find((x) => x.id === b.dataset.fijoEdit)));
  const sy = v.querySelector('#bb-sync'); if (sy) sy.onclick = async () => { sy.disabled = true; const r = await sincronizarBB(); toast(r.ok ? `Listo: ${r.n} cobros leídos` : 'No pude leer: ' + r.motivo, !r.ok); rerender(); };
  const out = v.querySelector('#bb-out'); if (out) out.onclick = async () => { await bb.auth.signOut(); S.bbUser = null; rerender(); };
  const inn = v.querySelector('#bb-in'); if (inn) inn.onclick = () => modal('Conectar Base Bambino', `<form id="f-bb" class="stack">
      <p class="sm muted">Entrá con el mismo usuario que usás en Base Bambino. Solo se leen tus cobros, no se cambia nada allá.</p>
      <label>Mail<input name="email" type="email" required></label><label>Contraseña<input name="pass" type="password" required></label>
      <button class="btn primary">Conectar</button></form>`, (m) => {
    m.querySelector('#f-bb').onsubmit = async (e) => {
      e.preventDefault();
      const r = await bb.auth.signInWithPassword({ email: e.target.email.value.trim(), password: e.target.pass.value });
      if (r.error) return toast('No pude entrar a Base Bambino: ' + r.error.message, true);
      await bbSesion(); cerrarModal(); const s = await sincronizarBB();
      toast(s.ok ? `Conectado. ${s.n} cobros leídos` : 'Conecté, pero no pude leer: ' + s.motivo, !s.ok); rerender();
    };
  });
}

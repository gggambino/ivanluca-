// Plata > Descargar: baja los movimientos a Excel (.xlsx) o CSV para analizarlos afuera (por ejemplo con otro agente).
import { S } from '../data.js';
import { hoy, addDias, parse, esc } from '../util.js';
import * as L from '../logic.js';
import { toast, modal, cerrarModal } from '../ui.js';

const XLSX_URL = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
const mesDe = (f) => String(f || '').slice(0, 7);
const mesMas = (mes, n) => { const d = parse(mes + '-01'); d.setMonth(d.getMonth() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const finMes = (mes) => addDias(mesMas(mes, 1) + '-01', -1);
const mesesEntre = (a, b) => { const out = []; for (let m = mesDe(a); m <= mesDe(b); m = mesMas(m, 1)) out.push(m); return out; };
const num = (x) => Math.round(Number(x || 0) * 100) / 100;

function presets() {
  const m = mesDe(hoy());
  return [
    ['Este mes', m + '-01', hoy()],
    ['Mes anterior', mesMas(m, -1) + '-01', addDias(m + '-01', -1)],
    ['Últimos 3 meses', mesMas(m, -2) + '-01', hoy()],
    ['Este año', m.slice(0, 4) + '-01-01', hoy()],
    ['Todo', (S.movs.map((x) => x.fecha).sort()[0] || m + '-01'), hoy()],
  ];
}

// Una fila por movimiento: lo personal y lo del gym, con columnas pensadas para que otro agente lo entienda sin explicación
function filasMovimientos(a, b) {
  const rows = [];
  const add = (r) => rows.push({ Fecha: r.fecha, Mes: mesDe(r.fecha), Cuenta: r.cuenta, Tipo: r.tipo, Origen: r.origen, Categoria: r.categoria || '', Detalle: r.detalle || '', Monto: num(r.monto), 'Monto con signo': num(r.tipo === 'Ingreso' ? r.monto : -r.monto), Medio: r.medio || '', Estado: r.estado, 'Descuenta del fijo': r.fijo || '', 'Hora de pago': r.hora || '' });
  S.movs.filter((m) => m.fecha >= a && m.fecha <= b).forEach((m) => add({ fecha: m.fecha, cuenta: 'Personal', tipo: m.tipo === 'ingreso' ? 'Ingreso' : 'Gasto', origen: 'Día a día', categoria: m.categoria, detalle: m.detalle, monto: m.monto, medio: m.medio, fijo: m.fijo_id ? (S.fijos.find((f) => f.id === m.fijo_id)?.concepto || '') : '', estado: m.estado === 'hecho' ? (m.tipo === 'ingreso' ? 'Cobrado' : 'Pagado') : (m.tipo === 'ingreso' ? 'A cobrar' : 'A pagar') }));
  for (const mes of mesesEntre(a, b)) {
    if (mes > mesDe(hoy())) continue;
    S.fijos.filter((f) => L.fijoVigente(f, mes)).forEach((f) => {
      const p = S.fijosPagos.find((x) => x.fijo_id === f.id && x.mes === mes);
      const dia = Math.min(f.dia_vto || 1, parse(finMes(mes)).getDate()); const ts = p?.pagado_ts ? new Date(p.pagado_ts) : null;
      const fecha = ts ? `${ts.getFullYear()}-${String(ts.getMonth() + 1).padStart(2, '0')}-${String(ts.getDate()).padStart(2, '0')}` : (p?.pagado_en || `${mes}-${String(dia).padStart(2, '0')}`);
      const hora = ts ? `${String(ts.getHours()).padStart(2, '0')}:${String(ts.getMinutes()).padStart(2, '0')}` : '';
      if (fecha < a || fecha > b) return;
      const resto = Math.max(0, L.montoFijoMes(f, mes) - L.consumoFijo(f, mes)); if (!p && !resto) return; // ya cubierto con gastos del día
      add({ fecha, cuenta: 'Personal', tipo: 'Gasto', origen: p ? 'Gasto fijo pagado' : 'Gasto fijo', categoria: 'Gastos fijos', detalle: f.concepto, hora, monto: p?.monto ?? resto, estado: p ? 'Pagado' : 'A pagar' });
    });
    const G = L.costosGym(mes, true);
    G.fijos.forEach((x) => { const fecha = `${mes}-01`; if (fecha >= a && fecha <= b) add({ fecha, cuenta: 'Gym', tipo: 'Gasto', origen: 'Costo fijo del gym', categoria: 'Costos del gym', detalle: x.f.concepto, monto: x.monto, estado: 'Pagado' }); });
    G.otros.filter((g) => g.fecha >= a && g.fecha <= b).forEach((g) => add({ fecha: g.fecha, cuenta: 'Gym', tipo: 'Gasto', origen: 'Otro gasto del gym', categoria: 'Costos del gym', detalle: g.concepto, monto: g.monto, estado: 'Pagado' }));
  }
  S.ingBB.filter((x) => x.fecha >= a && x.fecha <= b).forEach((x) => add({ fecha: x.fecha, cuenta: 'Gym', tipo: 'Ingreso', origen: 'Cobro Base Bambino', categoria: 'Cobros del gym', detalle: x.detalle || 'Cobro Base Bambino', monto: x.monto, estado: 'Cobrado' }));
  return rows.sort((x, y) => (x.Fecha < y.Fecha ? -1 : x.Fecha > y.Fecha ? 1 : 0));
}

function filasResumen(a, b) {
  return mesesEntre(a, b).filter((m) => m <= mesDe(hoy())).map((mes) => {
    const R = L.resumenMes(mes);
    return { Mes: mes, 'Cobros del gym': num(R.bb), 'Costos del gym': num(R.gym.total), 'Gym neto': num(R.bbNeto), 'Otros ingresos': num(R.manual), 'Ingresos totales': num(R.ingresos),
      'Gastos fijos pagados': num(R.fijosPagados), 'Gastos fijos sin pagar': num(R.fijosPend.reduce((s, f) => s + Number(f.monto), 0)), 'Gastos día a día': num(R.gastosVar), 'Gastos totales': num(R.gastos),
      Resultado: num(R.resultado), '% ahorro': R.ingresos > 0 ? Math.round((R.resultado / R.ingresos) * 1000) / 10 : '' };
  });
}

function filasCategorias(a, b) {
  const out = [];
  mesesEntre(a, b).forEach((mes) => L.resumenMes(mes).porCategoria.forEach(([k, v]) => out.push({ Mes: mes, Categoria: k, Monto: num(v) })));
  return out;
}

const LEEME = [
  ['Exportado de Ivan Luca', ''],
  ['Período', ''],
  ['', ''],
  ['Hoja Movimientos', 'Una fila por movimiento. Cuenta = Personal o Gym. Monto siempre positivo; "Monto con signo" es negativo para gastos.'],
  ['Origen', 'Día a día (cargado a mano), Gasto fijo pagado (con la fecha y hora en que lo marcaste pagado) o Gasto fijo (todavía a pagar), Cobro Base Bambino, Costo fijo del gym, Otro gasto del gym.'],
  ['Estado', 'Pagado / Cobrado ya ocurrió. A pagar / A cobrar todavía no.'],
  ['Cómo se calcula el resultado', 'Ingresos = (cobros del gym − costos del gym) + otros ingresos. Gastos = fijos pagados + día a día. Resultado = ingresos − gastos.'],
  ['Hoja Resumen por mes', 'Totales de cada mes con esa misma lógica (igual que el estado de resultados de la app).'],
  ['Hoja Por categoría', 'Gastos del día a día de cada mes agrupados por categoría.'],
  ['Moneda', 'Pesos argentinos (ARS).'],
];

function bajar(nombre, blob) {
  const u = URL.createObjectURL(blob); const el = document.createElement('a'); el.href = u; el.download = nombre;
  document.body.appendChild(el); el.click(); el.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000);
}

function aCSV(rows) {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const q = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => q(r[c])).join(','))].join('\n');
}

let cargaXLSX = null;
const xlsx = () => window.XLSX ? Promise.resolve(window.XLSX) : (cargaXLSX ||= new Promise((ok, mal) => {
  const s = document.createElement('script'); s.src = XLSX_URL; s.onload = () => ok(window.XLSX); s.onerror = () => { cargaXLSX = null; mal(new Error('No pude cargar el generador de Excel')); }; document.head.appendChild(s);
}));

export function abrirExportar() {
  const ps = presets();
  modal('Descargar movimientos', `<form id="f-exp" class="stack">
    <div class="chips">${ps.map(([l, a, b], i) => `<label class="pick"><input type="radio" name="pre" value="${i}" ${i === 2 ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div>
    <div class="row g"><label>Desde<input name="a" type="date" value="${ps[2][1]}" required></label><label>Hasta<input name="b" type="date" value="${ps[2][2]}" required></label></div>
    <div class="seg"><label class="pick"><input type="radio" name="fmt" value="xlsx" checked><span>Excel (.xlsx)</span></label><label class="pick"><input type="radio" name="fmt" value="csv"><span>CSV</span></label></div>
    <p class="muted sm" id="exp-info"></p>
    <p class="muted sm">El Excel trae 4 hojas: Movimientos, Resumen por mes, Por categoría y Léeme (explica cada columna, sirve para pasárselo a otro agente). El CSV trae solo los movimientos.</p>
    <button class="btn primary">Descargar</button></form>`, (md) => {
    const f = md.querySelector('#f-exp'); const info = md.querySelector('#exp-info');
    const contar = () => { const n = f.a.value && f.b.value && f.a.value <= f.b.value ? filasMovimientos(f.a.value, f.b.value).length : 0; info.textContent = `${n} movimientos en el período.`; };
    md.querySelectorAll('input[name=pre]').forEach((r) => r.onchange = () => { const p = ps[Number(r.value)]; f.a.value = p[1]; f.b.value = p[2]; contar(); });
    f.a.onchange = contar; f.b.onchange = contar; contar();
    f.onsubmit = async (e) => {
      e.preventDefault(); const a = f.a.value; const b = f.b.value;
      if (a > b) return toast('"Desde" tiene que ser antes que "Hasta"', true);
      const movs = filasMovimientos(a, b); const nombre = `ivanluca-plata_${a}_a_${b}`;
      if (f.fmt.value === 'csv') { bajar(nombre + '.csv', new Blob(['﻿' + aCSV(movs)], { type: 'text/csv;charset=utf-8' })); cerrarModal(); return toast('Descargado'); }
      const btn = f.querySelector('button.primary'); btn.disabled = true; btn.textContent = 'Armando el Excel…';
      try {
        const X = await xlsx(); const wb = X.utils.book_new();
        const hoja = (rows, cols) => { const ws = X.utils.json_to_sheet(rows.length ? rows : [{}], cols ? { header: cols } : undefined); if (rows.length) ws['!cols'] = Object.keys(rows[0]).map((k) => ({ wch: Math.max(k.length + 2, ...rows.slice(0, 200).map((r) => String(r[k] ?? '').length + 1)) })); ws['!autofilter'] = rows.length ? { ref: ws['!ref'] } : undefined; return ws; };
        X.utils.book_append_sheet(wb, hoja(movs), 'Movimientos');
        X.utils.book_append_sheet(wb, hoja(filasResumen(a, b)), 'Resumen por mes');
        X.utils.book_append_sheet(wb, hoja(filasCategorias(a, b)), 'Por categoría');
        const le = LEEME.map((r) => [...r]); le[1][1] = `${a} a ${b} (descargado el ${hoy()})`;
        const wl = X.utils.aoa_to_sheet(le); wl['!cols'] = [{ wch: 28 }, { wch: 110 }]; X.utils.book_append_sheet(wb, wl, 'Léeme');
        X.writeFile(wb, nombre + '.xlsx');
        cerrarModal(); toast('Excel descargado');
      } catch (err) { btn.disabled = false; btn.textContent = 'Descargar'; toast(String(err.message || err) + '. Probá con CSV.', true); }
    };
  });
}

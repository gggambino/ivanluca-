// Inicio > Calendario: el calendario completo, con todas las áreas
import * as Ag from './agenda.js';
import { tabsHoy } from './hoy.js';

export function html() {
  return `<header class="top"><div><p class="muted up">Organizá tus días, semanas y meses</p><h1>Calendario</h1></div></header>
  ${tabsHoy('calendario')}
  ${Ag.html('inicio', { areas: null })}`;
}
export function mount(v, rerender) { Ag.mount(v, 'inicio', { areas: null }, rerender); }

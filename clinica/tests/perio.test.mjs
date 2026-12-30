// Intérprete del periodontograma por voz: node tests/perio.test.mjs
import { newChart, newSession, applyText, cursorOf, describeCursor, summary, tokenize, normalizeChart } from '../src/lib/perio.js';
let fails = 0; const ok = (n, c) => { console.log((c ? 'OK   ' : 'FAIL ') + n); if (!c) fails++; };
let s = newSession(newChart('2026-12-30'));
ok('arranca en 18 vestibular distal', describeCursor(s) === 'Pieza 18 · vestibular · distal');
let r = applyText(s, 'tres dos tres'); s = r.session;
const t18 = s.chart.teeth[18].V;
ok('18 V: 3 2 3', t18[0].pd === 3 && t18[1].pd === 2 && t18[2].pd === 3);
ok('pasa a 17', cursorOf(s).tooth === 17);
s = applyText(s, '424').session; // reconocedor que junta cifras
ok('"424" son tres valores', s.chart.teeth[17].V.map((x) => x.pd).join() === '4,2,4');
s = applyText(s, 'sangrado').session;
ok('sangrado en el último sitio', s.chart.teeth[17].V[2].bop && !s.chart.teeth[17].V[0].bop);
s = applyText(s, '5 atrás 6').session;
ok('atrás corrige', s.chart.teeth[16].V[0].pd === 6);
s = applyText(s, '3 3 sangrado todo supuración movilidad 2 furcación 1').session;
ok('sangrado todo en 16 V', s.chart.teeth[16].V.every((x) => x.bop));
ok('supuración y movilidad', s.chart.teeth[16].V[2].sup && s.chart.teeth[16].mobility === 2);
ok('furcación en 16 V', s.chart.teeth[16].furcation.V === 1);
s = applyText(s, 'ausente').session;
ok('15 ausente y salta a 14', s.chart.teeth[15].absent && cursorOf(s).tooth === 14);
s = applyText(s, 'bueno a ver eh milímetros').session;
ok('ignora charla de fondo', cursorOf(s).tooth === 14 && s.site === 0);
s = applyText(s, 'pieza 26').session;
ok('salta a 26 vestibular', cursorOf(s).tooth === 26 && cursorOf(s).side === 'V');
ok('cuadrante 2 se dicta mesial primero', cursorOf(s).site === 2);
s = applyText(s, 'margen').session;
ok('modo margen vuelve al inicio', s.mode === 'mg' && cursorOf(s).tooth === 18);
s = applyText(s, '1 menos 2 0').session;
ok('margen con negativos', s.chart.teeth[18].V.map((x) => x.mg).join() === '1,-2,0');
// recorrido completo
let full = newSession(newChart());
for (let i = 0; i < 32 * 2; i++) full = applyText(full, '2 3 2').session;
ok('completa las 32 piezas', cursorOf(full) === null && describeCursor(full) === 'Sondaje completo');
ok('palatino 28→18: empieza por 28', full.chart.teeth[28].L.every((x) => x.pd != null));
const sm = summary(s.chart);
ok('índices', sm.sites === 9 && sm.present === 31 && sm.pd4 === 3 && sm.bopPct === 44);
ok('tokeniza palabras', tokenize('cuatro, cinco y Seis').filter((t) => t.n !== undefined).map((t) => t.n).join() === '4,5,6');
// periodontogramas incompletos se completan sin perder lo cargado
const nc = normalizeChart({ date: '2026-12-01', teeth: { 16: { V: [{ pd: 5 }], mobility: 2 } } });
ok('completa las piezas que faltan', Object.keys(nc.teeth).length === 32 && nc.teeth[11].V.length === 3);
ok('conserva lo cargado', nc.teeth[16].V[0].pd === 5 && nc.teeth[16].V[0].bop === false && nc.teeth[16].mobility === 2 && nc.teeth[16].L.length === 3);
ok('aguanta datos rotos', Object.keys(normalizeChart(null, '2026-01-01').teeth).length === 32 && normalizeChart({ teeth: 'x' }).teeth[18].V.length === 3);
console.log(fails ? `${fails} fallaron` : 'Todas las pruebas pasaron');
process.exit(fails ? 1 : 0);

// Eigene, vereinfachte Zeichnungen der üblichen Fahrzeugtypen. Die Farbe kommt aus --farbe, Fenster sind gestrichelte Linien.
const rumpf = (d) => `<path d="${d}" fill="var(--farbe)"/>`;
const glas = (d) => `<path d="${d}" fill="#eef4f7"/>`;
const fenster = (d, hoehe, muster, ton = '#eef4f7') => `<path d="${d}" stroke="${ton}" stroke-width="${hoehe}" stroke-dasharray="${muster}"/>`;
const dunkel = (d, breite) => `<path d="${d}" stroke="#000" stroke-opacity=".42" stroke-width="${breite}"/>`;
const hell = (d, breite) => `<path d="${d}" stroke="#fff" stroke-opacity=".45" stroke-width="${breite}"/>`;
const tuer = (...x) => x.map((a) => `<path d="M${a} 26h24v34h-24z" fill="var(--farbe)"/><path d="M${a} 26h24v34h-24z" fill="#fff" fill-opacity=".55"/><path d="M${a + 12} 26v34" stroke="#000" stroke-opacity=".4" stroke-width="2"/>`).join('');
const raeder = (...x) => `<path d="${x.map((a) => `M${a} 66h17`).join('')}" stroke="#2a333a" stroke-width="12" stroke-linecap="round" stroke-dasharray="0 16"/>`;
const buegel = (x, y = 22) => `<path d="M${x} ${y}l16-10-10-7h30" stroke="#3d4850" stroke-width="2.5"/>`;
const lok = buegel(58) + rumpf('M8 62V42Q14 24 34 22H128V62Z') + glas('M17 42Q21 31 33 29H40V42Z') + hell('M54 32H118M54 38H118', 2.5);
const bus = rumpf('M8 62V28Q8 18 18 18H198Q210 18 212 34V62Q212 66 208 66H12Q8 66 8 62Z') + fenster('M22 36H162', 18, '24 5')
  + glas('M172 26H198Q203 28 204 46H172Z') + dunkel('M94 26V64M118 26V64', 2.5)
  + '<path d="M46 66h.1M166 66h.1" stroke="#2a333a" stroke-width="22" stroke-linecap="round"/><path d="M46 66h.1M166 66h.1" stroke="#b9c3ca" stroke-width="9" stroke-linecap="round"/>';
const triebzug = rumpf('M8 62V46Q16 24 40 22H166V62Z M172 22H318V62H172Z M324 22H450Q474 24 482 46V62H324Z')
  + fenster('M48 38H158M178.5 38H311.5M332 38H442', 14, '18 5') + tuer(84, 202, 264, 382)
  + glas('M17 44Q23 31 40 29V44Z M473 44Q467 31 450 29V44Z') + raeder(28, 160, 312, 446);

export const BILDER = {
  rj: ['Railjet', lok + rumpf('M134 22H262V62H134Z M268 22H396V62H268Z M402 22H530V62H402Z M536 22H628Q652 26 670 52V62H536Z')
    + dunkel('M8 56H128M134 56H262M268 56H396M402 56H530M536 56H670', 12) + fenster('M149 37H248M283 37H382M417 37H516M543 37H621', 12, '15 6')
    + glas('M628 30Q642 33 653 46H628Z') + raeder(24, 94, 150, 228, 284, 362, 418, 496, 552, 630)],
  ice: ['ICE', buegel(214) + rumpf('M8 62V57Q34 26 84 22H166V62Z M172 22H336V62H172Z M342 22H506V62H342Z M512 22H594Q644 26 670 57V62H512Z')
    + dunkel('M66 36H166M172 36H336M342 36H506M512 36H612', 15) + fenster('M80 36H158M183.5 36H324.5M353.5 36H494.5M520 36H598', 9, '15 6')
    + hell('M14 52H166M172 52H336M342 52H506M512 52H664', 4) + glas('M31 41Q43 32 58 29V41Z M647 41Q635 32 620 29V41Z')
    + raeder(34, 132, 190, 302, 360, 472, 530, 628)],
  fern: ['Fernzug mit Lok', lok + rumpf('M134 22H262V62H134Z M268 22H396V62H268Z M402 22H530V62H402Z M536 22H664V62H536Z')
    + hell('M134 53H262M268 53H396M402 53H530M536 53H664', 3) + fenster('M149 37H248M283 37H382M417 37H516M551 37H650', 12, '15 6')
    + raeder(24, 94, 150, 228, 284, 362, 418, 496, 552, 630)],
  wb: ['Doppelstockzug', rumpf('M8 62V46Q16 14 48 10H166V62Z M172 10H336V62H172Z M342 10H506V62H342Z M512 10H630Q662 14 670 46V62H512Z')
    + dunkel('M17 34H166M172 34H336M342 34H506M512 34H661', 3) + fenster('M58 23H157M183.5 23H324.5M353.5 23H494.5M522 23H621', 10, '15 6')
    + fenster('M78 46H156M183.5 46H324.5M353.5 46H494.5M522 46H600', 10, '15 6') + glas('M18 40Q24 22 44 18V40Z M660 40Q654 22 634 18V40Z')
    + raeder(26, 132, 190, 302, 360, 472, 530, 636)],
  nacht: ['Nachtzug mit Lok', lok + rumpf('M134 22H308V62H134Z M314 22H488V62H314Z M494 22H670V62H494Z')
    + fenster('M150 38H292M330 38H472M511 38H653', 13, '10 12', '#ffd97a') + hell('M134 54H308M314 54H488M494 54H670', 3)
    + raeder(24, 94, 152, 274, 332, 454, 512, 636)],
  regio: ['Triebzug', triebzug],
  s: ['Triebzug', triebzug],
  u: ['U-Bahn', rumpf('M8 62V34Q10 22 24 22H156V62Z M162 22H310V62H162Z M316 22H464V62H316Z M470 22H602Q616 22 618 34V62H470Z')
    + fenster('M34 38H144M174.5 38H297.5M328.5 38H451.5M482 38H592', 14, '17 9.5') + tuer(52, 104, 184, 264, 338, 418, 498, 550)
    + glas('M14 44V34Q15 29 26 29V44Z M612 44V34Q611 29 600 29V44Z') + raeder(26, 124, 180, 276, 334, 430, 486, 584)],
  bim: ['Straßenbahn', buegel(170, 20) + rumpf('M8 66V48Q12 22 34 20H346Q368 22 372 48V66Q372 70 366 70H14Q8 70 8 66Z') + fenster('M53 38H327', 20, '26 5')
    + glas('M17 48Q20 30 36 28H42V48Z M363 48Q360 30 344 28H338V48Z') + '<path d="M104 20V70M190 20V70M276 20V70" stroke="var(--farbe)" stroke-width="7"/>' + dunkel('M104 20V70M190 20V70M276 20V70', 7)
    + '<path d="M40 71H78M128 71H166M214 71H252M302 71H340" stroke="#2a333a" stroke-width="6" stroke-linecap="round"/>'],
  bus: ['Linienbus', bus],
  sev: ['Bus', bus],
  schiff: ['Fahrgastschiff', '<path d="M196 16V4h30l-8 5 8 5h-30" fill="var(--farbe)"/>' + rumpf('M70 34V16H178L190 34Z M40 52V34H250L268 52Z M8 48H330Q318 66 296 70H34Q16 66 8 48Z')
    + fenster('M82 25H172', 9, '15 6') + fenster('M56 42H244', 9, '18 7') + hell('M20 57H314', 3)
    + '<path d="M0 74q10-6 20 0t20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0" stroke="#7fa9c4" stroke-width="3"/>'],
  seil: ['Seilbahn', '<path d="M0 22L420 2" stroke="#3d4850" stroke-width="2.5"/><path d="M90 18V32M290 8V24" stroke="#3d4850" stroke-width="4"/>'
    + rumpf('M60 32H120Q128 32 128 40V68Q128 76 120 76H60Q52 76 52 68V40Q52 32 60 32Z M260 24H320Q328 24 328 32V60Q328 68 320 68H260Q252 68 252 60V32Q252 24 260 24Z')
    + glas('M59 40H87V56H59Z M93 40H121V56H93Z M259 32H287V48H259Z M293 32H321V48H293Z')],
};

const ZUG = new Set(['rj', 'ice', 'fern', 'wb', 'nacht', 'regio', 's']);

/** Zeichnung samt Bildunterschrift zu einem Fahrzeug */
export function bild(f) {
  const art = f.k === 'fern' && /^ICE\b/.test(f.n) ? 'ice' : f.k;
  if (!BILDER[art]) return null;
  const [name, form] = BILDER[art];
  const n = document.createElement('figure');
  n.innerHTML = `<svg viewBox="0 0 680 80" fill="none" aria-hidden="true">${form}</svg>`; // nur feste Zeichnungen von oben
  const text = document.createElement('figcaption');
  text.textContent = ZUG.has(art) ? `Üblicher Zugtyp: ${name}` : `Symbolbild: ${name}`;
  n.append(text);
  return n;
}

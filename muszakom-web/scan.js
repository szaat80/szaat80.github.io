/* Műszakom webes beolvasó mag — böngészőben és Node tesztben is fut.
   Logika az Android v4.6 nyomán: rács felmérése, sorról sorra, cellánként
   nagyítva, többszöri menet szavazással, bizonytalan cella jelölve.
   Jelet szabály alapján nem ír át; létszámkorlát csak figyelmeztetés. */
(function (root) {
  'use strict';

  function median(a) { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; }

  /* Sötét vonalak vetületből: egymás melletti erős oszlopok/sorok csoportosítva. */
  function lineGroups(proj, thr) {
    const groups = [];
    for (let i = 0; i < proj.length; i++) {
      if (proj[i] > thr) {
        if (groups.length && i - groups[groups.length - 1][1] <= 3) groups[groups.length - 1][1] = i;
        else groups.push([i, i]);
      }
    }
    return groups.map(g => Math.round((g[0] + g[1]) / 2));
  }

  /* Rács felmérése szürke képből (v: Uint8Array, 0=sötét).
     Visszaad: {colLines, rowLines, dayStart (index a colLines-ban), personRows:[[y0,y1]..], nameRight} */
  function detectGrid(gray, daysInMonth) {
    const { w, h, v } = gray;
    const rowProj = new Float32Array(h), colProj = new Float32Array(w);
    for (let y = 0; y < h; y++) {
      let c = 0; const off = y * w;
      for (let x = 0; x < w; x++) if (v[off + x] < 150) { c++; colProj[x]++; }
      rowProj[y] = c / w;
    }
    for (let x = 0; x < w; x++) colProj[x] /= h;
    let colLines = lineGroups(colProj, 0.28);
    let rowLines = lineGroups(rowProj, 0.42);
    if (colLines.length < 10 || rowLines.length < 5) return null;
    // csak a táblázat törzséhez tartozó, közel egyenletes közű függőleges vonalak
    const gaps = [];
    for (let i = 1; i < colLines.length; i++) gaps.push(colLines[i] - colLines[i - 1]);
    const medGap = median(gaps.filter(g => g > 8));
    colLines = colLines.filter((x, i) => i === 0 || (x - colLines[i - 1] > medGap * 0.55 && x - colLines[i - 1] < medGap * 1.8));
    // naposzlopok kezdete: a név és az 1. nap között lehet egy üres segédoszlop (Á),
    // a végén ÖSSZ oszlop. A vonalszámból és a hónap napjaiból döntünk.
    let dayStart = colLines.length - 1 - daysInMonth; // utolsó vonal = utolsó nap | ÖSSZ
    if (dayStart < 0) dayStart = 0;
    if (dayStart > 2) dayStart = 2;
    // személysorok: vonalközök, névterületi tintával; a fejléc/részleg és az üres
    // elválasztó sor után kezdődnek
    const intervals = [];
    for (let i = 0; i + 1 < rowLines.length; i++) {
      const y0 = rowLines[i], y1 = rowLines[i + 1];
      if (y1 - y0 < 12) continue;
      let ink = 0, tot = 0;
      const x1 = Math.max(10, colLines[0] - 4);
      for (let y = Math.round(y0 + (y1 - y0) * 0.25); y < y0 + (y1 - y0) * 0.8; y += 2) for (let x = 4; x < x1; x += 2) { tot++; if (v[y * w + x] < 150) ink++; }
      intervals.push({ y0, y1, h: y1 - y0, nameInk: tot ? ink / tot : 0 });
    }
    const heights = intervals.map(i => i.h).filter(x => x > 0);
    const medH = median(heights);
    let start = 0;
    for (let i = 0; i < intervals.length; i++) {
      if (intervals[i].nameInk < 0.015 && intervals[i].h > medH * 0.7) start = i + 1; // üres elválasztó
    }
    let personRows = intervals.slice(start).filter(i => i.nameInk > 0.02 && i.h > medH * 0.55 && i.h < medH * 1.7);
    if (personRows.length < 2) personRows = intervals.filter(i => i.nameInk > 0.02).slice(-20);
    return { colLines, rowLines, dayStart, personRows: personRows.map(i => [i.y0, i.y1]), nameRight: colLines[0] };
  }

  /* Egy cellafolt alakjellemzői a sötét tinta alapján (színezést nem figyel:
     a küszöb a folt saját hátteréhez képest sötét képpontot keres). */
  function features(gray, x0, y0, x1, y1) {
    const { w, v } = gray;
    const pw = Math.max(3, x1 - x0), ph = Math.max(3, y1 - y0);
    const patch = new Array(pw * ph);
    for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) patch[y * pw + x] = v[(y0 + y) * w + (x0 + x)];
    const bg = median(patch);
    const thr = Math.max(60, Math.min(bg - 70, 175));
    const m = patch.map(p => p < thr);
    for (let y = 0; y < ph; y++) { let c = 0; for (let x = 0; x < pw; x++) if (m[y * pw + x]) c++; if (c > pw * 0.75) for (let x = 0; x < pw; x++) m[y * pw + x] = false; }
    for (let x = 0; x < pw; x++) { let c = 0; for (let y = 0; y < ph; y++) if (m[y * pw + x]) c++; if (c > ph * 0.75) for (let y = 0; y < ph; y++) m[y * pw + x] = false; }
    let n = 0, minx = pw, maxx = -1, miny = ph, maxy = -1, sx = 0, sy = 0;
    for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) if (m[y * pw + x]) {
      n++; sx += x; sy += y;
      if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
    }
    const f = { ink: n / (pw * ph), bw: 0, bh: 0, rcol: 0, mrow: 0, diag: 0, top: 0 };
    if (n < 3 || maxx < 0) return f;
    f.bw = (maxx - minx + 1) / pw; f.bh = (maxy - miny + 1) / ph;
    const mx = sx / n, my = sy / n; let sxy = 0, sxx = 0, syy = 0;
    for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) if (m[y * pw + x]) {
      sxy += (x - mx) * (y - my); sxx += (x - mx) * (x - mx); syy += (y - my) * (y - my);
    }
    f.diag = (sxx > 0 && syy > 0) ? sxy / Math.sqrt(sxx * syy) : 0;
    const bw = maxx - minx + 1, bh = maxy - miny + 1;
    let rN = 0, rT = 0, mN = 0, mT = 0;
    for (let y = miny; y <= maxy; y++) for (let x = minx; x <= maxx; x++) {
      if (x >= minx + 2 * bw / 3) { rT++; if (m[y * pw + x]) rN++; }
      if (y >= miny + bh / 3 && y < miny + 2 * bh / 3) { mT++; if (m[y * pw + x]) mN++; }
    }
    f.rcol = rT ? rN / rT : 0; f.mrow = mT ? mN / mT : 0;
    // felső negyed tintája: az É ékezete itt jelenik meg (Android CellScan)
    let topN = 0; const topH = Math.max(1, Math.floor(ph / 4));
    for (let y = 0; y < topH; y++) for (let x = 0; x < pw; x++) if (m[y * pw + x]) topN++;
    f.top = topN / (topH * pw);
    return f;
  }

  /* Tintás cella osztályozása alak alapján. */
  function classifyInk(f) {
    if (!f || f.ink < 0.015) return { code: '', uncertain: false, score: 0 };
    let code, score;
    if (f.bw >= 0.5) { // kétbetűs: DE / SZ — középső sáv telítettsége dönt
      score = f.mrow - 0.47;
      code = score > 0 ? 'DE' : 'SZ';
    } else { // egybetűs: N / É — jobb oszlop és középső sáv
      // Android CellScan képlete: ékezet (top), magasság, jobb oldal, középsáv.
      // Küszöb a valódi fotón mért csoportok közé igazítva: É pontszám
      // medián +0,38, leggyengébb -0,20; N medián -1,13, legerősebb
      // (kézi javítás nélkül) -0,56. A -0,35 határ mindkét oldaltól távol van.
      score = (0.55 - f.rcol) * 2 + (f.bh - 0.52) * 1.5 + ((f.top || 0) - 0.09) * 2 + (0.65 - f.mrow);
      code = score > -0.35 ? 'É' : 'N';
    }
    let uncertain = (code === 'É' || code === 'N') && f.bw < 0.5
      ? Math.abs(score + 0.35) < 0.12 : Math.abs(score) < 0.08;
    if (f.diag < -0.35) uncertain = true; // áthúzás / kézírás gyanúja
    return { code, uncertain, score };
  }

  const OCR_MAP = { 'E': 'É', 'NE': 'É', 'BE': 'É', 'OE': 'É', 'HZ': 'N', 'DE': 'DE', 'SZ': 'SZ', 'N': 'N', 'É': 'É' };
  function ocrCode(text) {
    const t = String(text || '').toUpperCase().replace(/[.,\[\]|]/g, '').replace(/[£€]/g, 'É');
    return OCR_MAP[t] || '';
  }

  /* Teljes beolvasás: rács + soronként, cellánként többszöri menet szavazással.
     ocrGrid: OCR-ből származó kódok [sor][nap] (lehet üres), a tinta dönt vele együtt. */
  function scanTable(gray, daysInMonth, ocrGrid, log) {
    const grid = detectGrid(gray, daysInMonth);
    if (!grid) return null;
    const { colLines, dayStart, personRows } = grid;
    const codes = [], uncertain = [];
    let uncCount = 0, signCount = 0;
    const insets = [[0.14, 0.12, 0.88, 0.9], [0.1, 0.08, 0.92, 0.94], [0.18, 0.16, 0.84, 0.86], [0.14, 0.12, 0.88, 0.9]];
    for (let i = 0; i < personRows.length; i++) {
      const [ry0, ry1] = personRows[i];
      const row = [], urow = [];
      for (let d = 0; d < daysInMonth; d++) {
        const cx0 = colLines[dayStart + d], cx1 = colLines[dayStart + d + 1];
        if (cx0 === undefined || cx1 === undefined) { row.push(''); urow.push(true); continue; }
        const votes = {};
        let diagMin = 0;
        for (const [ix0, iy0, ix1, iy1] of insets) {
          const f = features(gray,
            Math.round(cx0 + (cx1 - cx0) * ix0), Math.round(ry0 + (ry1 - ry0) * iy0),
            Math.round(cx0 + (cx1 - cx0) * ix1), Math.round(ry0 + (ry1 - ry0) * iy1));
          const v = classifyInk(f);
          votes[v.code] = (votes[v.code] || 0) + 1;
          if (f.diag < diagMin) diagMin = f.diag;
        }
        let inkCode = '', best = -1, tie = false;
        for (const k in votes) { if (votes[k] > best) { best = votes[k]; inkCode = k; tie = false; } else if (votes[k] === best) tie = true; }
        const ocr = (ocrGrid && ocrGrid[i] && ocrGrid[i][d]) || '';
        let code = inkCode, unc = tie || best < 3;
        if (ocr && inkCode) {
          if (ocr === inkCode) unc = unc && best < 4;
          else if ((ocr === 'DE' || ocr === 'SZ') && (inkCode === 'DE' || inkCode === 'SZ')) { code = ocr; unc = false; }
          else { code = inkCode; unc = true; }
        } else if (ocr && !inkCode) { code = ''; unc = true; } // tinta nélküli OCR-jel: nem hisszük el csendben
        if (diagMin < -0.35 && code) unc = true; // kézzel javított cella gyanúja
        if (!code) unc = unc && !!ocr;
        row.push(code); urow.push(!!unc);
        if (code) signCount++;
        if (unc) uncCount++;
      }
      codes.push(row); uncertain.push(urow);
      if (log) log('Sor kész (' + (i + 1) + '/' + personRows.length + '): ' + row.filter(Boolean).length + ' jel, bizonytalan ' + urow.filter(Boolean).length);
    }
    return { grid, codes, uncertain, signCount, uncertainCount: uncCount };
  }


  /* ===== Névfelismerés javítása (Android OcrParse mintájára) =====
     Magyar névelem-szótár, ékezetjavítás, csak egyértelmű találatnál javít.
     Torz maradékok (kódjelek a névben, „Sor 11”, ismételt betűs szemét)
     kiszűrve; a nyers olvasat a naplóban marad. */
  function foldName(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '');
  }
  function lev(a, b) {
    let prev = [], cur = [];
    for (let j = 0; j <= b.length; j++) prev[j] = j;
    for (let i = 1; i <= a.length; i++) {
      cur[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      }
      const t = prev; prev = cur; cur = t;
    }
    return prev[b.length];
  }
  const NAME_WORDS = {};
  [['julia','Júlia'],['julka','Júlia'],['mate','Máté'],['viktoria','Viktória'],['zsuzsanna','Zsuzsanna'],
   ['zsuzsa','Zsuzsa'],['ilona','Ilona'],['eva','Éva'],['nora','Nóra'],['nikolett','Nikolett'],
   ['katalin','Katalin'],['maria','Mária'],['erzsebet','Erzsébet'],['margit','Margit'],
   ['anna','Anna'],['andrea','Andrea'],['agnes','Ágnes'],['judit','Judit'],['edit','Edit'],
   ['timea','Tímea'],['monika','Mónika'],['gabriella','Gabriella'],['krisztina','Krisztina'],
   ['aniko','Anikó'],['ildiko','Ildikó'],['eszter','Eszter'],['reka','Réka'],['dora','Dóra'],
   ['zsofia','Zsófia'],['beata','Beáta'],['hajnalka','Hajnalka'],['rozsa','Rózsa'],
   ['laszlo','László'],['jozsef','József'],['sandor','Sándor'],['peter','Péter'],
   ['zoltan','Zoltán'],['istvan','István'],['janos','János'],['ferenc','Ferenc'],
   ['gyorgy','György'],['tibor','Tibor'],['attila','Attila'],['norbert','Norbert'],
   ['gabor','Gábor'],['balazs','Balázs'],['tamas','Tamás'],['andras','András'],
   ['szilagyi','Szilágyi'],['bodnar','Bodnár'],['toth','Tóth'],['hegedus','Hegedűs'],
   ['klepacsne','Klepácsné'],['muranyi','Murányi'],['agardine','Agárdiné'],
   ['szendrei','Szendrei'],['kathi','Kathi'],['kovacs','Kovács'],['nagy','Nagy'],['szabo','Szabó'],['horvath','Horváth'],
   ['zovanyi','Zoványi'],['anda','Anda'],['feher','Fehér'],['torok','Török'],['balint','Bálint'],
   ['szekely','Székely'],['magyar','Magyar'],['kiraly','Király'],['vincze','Vincze'],['kelemen','Kelemen'],
   ['varga','Varga'],['kiss','Kiss'],['molnar','Molnár'],['nemeth','Németh'],
   ['balogh','Balogh'],['farkas','Farkas'],['papp','Papp'],['takacs','Takács'],
   ['juhasz','Juhász'],['lakatos','Lakatos'],['meszaros','Mészáros'],['olah','Oláh'],
   ['simon','Simon'],['racz','Rácz'],['fekete','Fekete'],['szilagyine','Szilágyiné'],
   ['antalne','Antalné'],['jozsefne','Józsefné'],['zoltanne','Zoltánné'],['peterne','Péterné'],
   ['laszlone','Lászlóné'],['sandorne','Sándorné'],['istvanne','Istvánné'],
   ['janosne','Jánosné'],['ferencne','Ferencné'],['gyorgyne','Györgyné']
  ].forEach(e => { NAME_WORDS[e[0]] = e[1]; });
  const SURNAMES = [['anda','Anda'],['zovanyi','Zoványi'],['kathi','Kathi'],['szendrei','Szendrei'],
    ['bodnar','Bodnár'],['hegedus','Hegedűs'],['muranyi','Murányi'],['agardine','Agárdiné'],
    ['klepacsne','Klepácsné'],['kovacs','Kovács'],['szabo','Szabó'],['toth','Tóth'],
    ['kiss','Kiss'],['nagy','Nagy'],['horvath','Horváth'],['varga','Varga'],['molnar','Molnár']];
  function dictName(part) {
    const f = foldName(part);
    if (NAME_WORDS[f]) return NAME_WORDS[f];
    if (f.length > 2 && f[0] === f[1] && NAME_WORDS[f.slice(1)]) return NAME_WORDS[f.slice(1)];
    if (f.startsWith('l') && NAME_WORDS['i' + f.slice(1)]) return NAME_WORDS['i' + f.slice(1)];
    // I/l betűcsere szó elején: liona -> ilona
    if (f.length > 3 && NAME_WORDS[f[1] + f[0] + f.slice(2)]) return NAME_WORDS[f[1] + f[0] + f.slice(2)];
    if (f.length >= 4) {
      const maxDist = f.length >= 7 ? 2 : 1;
      let found = null, bestDist = maxDist + 1;
      for (const key in NAME_WORDS) {
        if (Math.abs(key.length - f.length) > maxDist) continue;
        if (maxDist === 2 && key[0] !== f[0]) continue;
        const d = lev(f, key);
        if (d < bestDist) { bestDist = d; found = NAME_WORDS[key]; }
        else if (d === bestDist && d <= maxDist) found = null;
      }
      return bestDist <= maxDist ? found : null;
    }
    return null;
  }
  function surnameNear(part) {
    const f = foldName(part);
    let found = null;
    for (const e of SURNAMES) {
      if (e[0] === f) return e[1];
      if (Math.abs(e[0].length - f.length) <= 1 && lev(f, e[0]) === 1) {
        if (found) return null;
        found = e[1];
      }
    }
    return found;
  }
  function prettyName(name) {
    let r = String(name || '').normalize('NFC')
      .replace(/[õô]/g, 'ő').replace(/[ÕÔ]/g, 'Ő').replace(/[ûũ]/g, 'ű').replace(/[ÛŨ]/g, 'Ű')
      .replace(/â/g, 'á').replace(/Â/g, 'Á').replace(/ê/g, 'é').replace(/Ê/g, 'É')
      .replace(/î/g, 'í').replace(/Î/g, 'Í').replace(/ı/g, 'i').replace(/ł/g, 'l').replace(/đ/g, 'd')
      .replace(/[^A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű\-' ]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!r) return '';
    const words = r.split(' ');
    let married = false;
    for (let k = 1; k < words.length; k++) if (foldName(words[k]).endsWith('ne') && foldName(words[k]).length > 4) married = true;
    const out = [];
    words.forEach((word, wi) => {
      const fixed = [];
      word.split('-').forEach(part => {
        if (!part) return;
        if (wi === 0 && married) { const sur = surnameNear(part); if (sur) { fixed.push(sur); return; } }
        const dict = dictName(part);
        if (dict) { fixed.push(dict); return; }
        let low = part.toLowerCase();
        if (low.endsWith('ne') && low.length > 4 && !low.endsWith('né')) low = low.slice(0, -2) + 'né';
        fixed.push(low.charAt(0).toUpperCase() + low.slice(1));
      });
      if (fixed.length) out.push(fixed.join('-'));
    });
    return out.join(' ');
  }
  const NAME_JUNK = { n:1, e:1, de:1, sz:1, p:1, b:1, degy:1, nev:1, ossz:1, sor:1, reszleg:1,
    osztaly:1, korhaz:1, beosztas:1, munkaido:1, kotelezo:1, oraszam:1, gyogyszeroszto:1 };
  /* Nyers OCR-név tisztítása: kódjelek, fejlécszavak, számok, ismételt
     betűs és magánhangzó nélküli maradékok ki. Kódjelnél a név véget ér
     (a cella jelei szivárogtak be), ahogy az Android extractName teszi. */
  function cleanName(raw) {
    const tokens = String(raw || '').replace(/[^A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű0-9\-' ]/g, ' ').split(/\s+/).filter(Boolean);
    const out = [];
    for (const tok of tokens) {
      const f = foldName(tok);
      if (/\d/.test(tok)) { if (out.length) break; else continue; }
      if (NAME_JUNK[f]) { if (out.length >= 2) break; else continue; }
      if (f.length < 3) continue;
      if (/^(.)\1+$/.test(f)) continue;                 // AAA típusú szemét
      if (!/[aeiou]/.test(f) && !dictName(tok)) continue; // magánhangzó nélküli maradék
      out.push(tok);
      if (out.length >= 4) break;
    }
    if (!out.length) return '';
    return prettyName(out.join(' '));
  }
  function nameScore(name) {
    if (!name) return -10;
    const words = name.split(' ');
    let dict = 0, junk = 0;
    words.forEach(w => { if (dictName(w)) dict++; else if (!/[aeiouáéíóöőúüű]/i.test(w)) junk++; });
    return dict * 3 + words.length * 2 + name.length / 10 - junk * 2;
  }
  /* Többszöri menet szavazása: legjobb jelölt, szópozíciónként többségi
     javítással. Bizonytalan, ha kevés a szótári találat vagy a menetek
     erősen eltérnek — ilyenkor kézi javítást kérünk, nem találgatunk. */
  function voteNames(candidates) {
    const cleaned = (candidates || []).map(cleanName).filter(Boolean);
    if (!cleaned.length) return { name: '', uncertain: true, score: 0, cleaned };
    let best = cleaned[0];
    cleaned.forEach(c => { if (nameScore(c) > nameScore(best)) best = c; });
    const words = best.split(' ');
    const voted = words.map((w, pos) => {
      const tally = {};
      cleaned.forEach(c => {
        const cw = c.split(' ');
        let cand = cw[pos];
        if (!cand || lev(foldName(cand), foldName(w)) > 2) {
          cand = cw.find(x => lev(foldName(x), foldName(w)) <= 2);
        }
        if (cand) { const k = foldName(cand); tally[k] = tally[k] || { n: 0, w: cand }; tally[k].n++; }
      });
      let win = w, winKey = -1;
      for (const k in tally) {
        const key = tally[k].n * 10 + (dictName(tally[k].w) ? 3 : 0) + tally[k].w.length / 10;
        if (key > winKey) { winKey = key; win = tally[k].w; }
      }
      return win;
    });
    const name = prettyName(voted.join(' '));
    const dictHits = name.split(' ').filter(w => dictName(w)).length;
    const agree = cleaned.filter(c => foldName(c) === foldName(name)).length;
    const uncertain = name.split(' ').length < 2 || dictHits === 0 ||
      (cleaned.length > 1 && agree === 0 && dictHits < name.split(' ').length);
    return { name, uncertain, score: nameScore(name), cleaned };
  }
  /* Névcellafolt előkészítése OCR-hez: belső vágás, rácsvonalak eltávolítása
     (hosszú sötét sor/oszlop), küszöbölés, nagyítás, fehér keret, élesítés.
     Visszaad: {w,h,v} szürke kép. A vonalak nélkül az első betű sem olvad
     össze a táblázat szélével. */
  function namePatch(gray, row, nameRight, scale, sharpen, thrDelta) {
    const { w, v } = gray;
    const rh = row[1] - row[0];
    const x0 = Math.max(0, Math.round(nameRight * 0.015)), x1 = Math.max(x0 + 10, nameRight - 3);
    const y0 = Math.round(row[0] + rh * 0.08), y1 = Math.round(row[1] - rh * 0.04);
    const cw = x1 - x0, ch = Math.max(6, y1 - y0);
    const sample = [];
    for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) sample.push(v[y * w + x]);
    const bg = median(sample);
    const thr = Math.max(100, Math.min(bg - 80 + (thrDelta || 0), 215));
    const m = new Uint8Array(cw * ch);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) m[y * cw + x] = v[(y0 + y) * w + (x0 + x)] < thr ? 1 : 0;
    for (let y = 0; y < ch; y++) { let c = 0; for (let x = 0; x < cw; x++) c += m[y * cw + x]; if (c > cw * 0.55) for (let x = 0; x < cw; x++) m[y * cw + x] = 0; }
    for (let x = 0; x < cw; x++) { let c = 0; for (let y = 0; y < ch; y++) c += m[y * cw + x]; if (c > ch * 0.55) for (let y = 0; y < ch; y++) m[y * cw + x] = 0; }
    let s = scale || 3;
    s = Math.min(s, Math.max(1, 1500 / cw), Math.max(1, 220 / ch));
    const ow = Math.round(cw * s), oh = Math.round(ch * s), padX = 24, padY = 16;
    const W = ow + padX * 2, H = oh + padY * 2;
    const out = new Uint8Array(W * H).fill(255);
    for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
      const gx = x / s, gy = y / s;
      const ix = Math.floor(gx), iy = Math.floor(gy), fx = gx - ix, fy = gy - iy;
      const px = (xx, yy) => m[Math.min(ch - 1, yy) * cw + Math.min(cw - 1, xx)] ? 0 : 255;
      const val = px(ix, iy) * (1 - fx) * (1 - fy) + px(ix + 1, iy) * fx * (1 - fy) +
                  px(ix, iy + 1) * (1 - fx) * fy + px(ix + 1, iy + 1) * fx * fy;
      out[(y + padY) * W + (x + padX)] = Math.round(val);
    }
    if (sharpen) {
      const src = out.slice();
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        const blur = (src[i - W] + src[i + W] + src[i - 1] + src[i + 1]) / 4;
        out[i] = Math.max(0, Math.min(255, Math.round(src[i] + (src[i] - blur) * 1.2)));
      }
    }
    return { w: W, h: H, v: out };
  }

  const api = { detectGrid, features, classifyInk, ocrCode, scanTable, median,
    prettyName, cleanName, voteNames, namePatch, foldName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.MuszakomScan = api;
})(typeof window !== 'undefined' ? window : globalThis);

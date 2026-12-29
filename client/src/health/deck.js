// The Health section: Control Deck, drawn into its own shadow root so its look
// and Wealthline's styles can't affect each other. It renders strings and swaps
// them in whole; React only mounts it (see HealthPage.jsx).
import css from './deck.css?raw';
import {
  DAY_MAX,
  CARDIO_CAP,
  STRENGTH_CAP,
  REST_MAX,
  SEASON_WEEKS,
  DAILY,
  clamp,
  addDays,
  mondayOf,
  weekDays,
  daysBetween,
  lockTime,
  isEditable,
  FACTS,
  FOOD_PARTS,
  factsOf,
  blankDay,
  plate,
  createScorer
} from '../../../server/health/scoring.mjs';
import { trackSave } from './saves.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const f1 = (v) => (v < -0.04 ? '−' : '') + (Math.round(Math.abs(v) * 10 + 1e-6) / 10).toFixed(1);
const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const weekday = (k, style = 'long') => new Date(k + 'T12:00:00').toLocaleDateString(undefined, { weekday: style });
const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const TABS = ['entry', 'matchup', 'league'];

export function mountDeck(parent, { api, onTab, onReady }) {
  const host = document.createElement('div');
  parent.append(host);
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${css}</style>
<svg id="field" viewBox="0 0 1200 1200" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path vector-effect="non-scaling-stroke" d="M823 326Q795 334 777 350Q759 367 752 391Q744 415 755 443Q766 471 789 486Q811 501 846 502Q881 503 904 489Q927 474 938 450Q949 425 943 395Q938 365 917 346ZM782 295Q759 304 737 323Q714 341 699 368Q684 395 684 419Q684 443 699 472Q714 501 731 516Q748 532 777 544Q805 557 829 559Q852 562 884 554Q915 547 936 531Q957 516 972 491Q987 465 991 430Q994 395 983 367Q972 339 955 321Q937 304 909 293Q881 282 843 283ZM752 267Q729 276 706 291Q684 305 661 327Q638 349 626 372Q613 395 617 433Q620 471 634 494Q648 516 666 535Q684 553 706 568Q729 584 758 596Q788 608 819 612Q851 616 881 611Q911 606 938 591Q965 577 984 557Q1003 538 1015 512Q1027 486 1032 456Q1036 425 1031 395Q1026 365 1014 341Q1003 317 980 295Q957 274 934 264Q911 254 873 250ZM734 235Q710 243 681 256Q653 268 630 281Q608 293 585 307Q562 322 539 343Q516 364 511 395Q505 425 518 453Q532 481 547 501Q562 521 582 541Q602 562 620 577Q638 593 661 608Q684 624 712 639Q741 653 766 661Q790 668 828 672Q866 676 896 671Q927 666 956 652Q986 638 1004 623Q1021 608 1037 585Q1052 562 1062 532Q1073 501 1075 463Q1078 425 1070 389Q1063 353 1052 329Q1040 304 1021 283Q1003 261 980 248Q957 234 927 225Q896 217 858 216ZM820 184Q790 186 759 192Q729 198 699 206Q668 214 638 222Q608 231 577 239Q547 246 515 252Q483 258 447 264Q410 270 380 277Q349 285 327 301Q304 318 304 342Q304 366 319 388Q334 410 357 432Q380 454 398 470Q417 486 436 503Q456 520 478 539Q501 559 521 576Q541 592 559 608Q578 623 600 640Q623 656 646 671Q668 686 695 700Q722 714 748 724Q775 734 805 740Q835 745 873 745Q911 745 942 739Q972 733 996 723Q1020 714 1043 699Q1065 684 1082 661Q1100 638 1111 608Q1122 577 1126 547Q1130 516 1128 478Q1127 441 1122 410Q1117 380 1107 349Q1097 319 1085 296Q1073 273 1053 251Q1033 229 1010 217Q987 204 957 196Q927 187 896 185ZM1106 38Q1104 76 1109 106Q1114 137 1142 145Q1170 154 1185 152M1192 445Q1185 416 1177 387Q1170 359 1162 331Q1154 304 1145 273Q1137 243 1128 213Q1119 182 1091 170Q1063 157 1029 155Q995 152 961 150Q927 147 889 147Q851 147 815 149Q779 152 747 156Q714 160 684 165Q653 169 615 174Q577 178 539 180Q501 181 463 180Q425 179 387 178Q349 177 311 179Q273 182 244 190Q215 197 191 213Q167 228 153 251Q139 273 138 296Q137 319 152 349Q166 380 182 397Q197 414 220 433Q243 452 266 467Q289 483 311 499Q334 514 357 529Q380 545 402 561Q425 577 444 592Q464 608 483 623Q502 638 525 656Q547 674 570 692Q592 709 615 726Q638 743 661 757Q684 772 706 783Q729 795 759 805Q790 815 820 819Q851 823 889 822Q927 821 957 817Q987 813 1018 808Q1048 802 1078 794Q1109 786 1137 773Q1164 759 1182 742Q1200 725 1200 725M1026 23Q1016 46 994 66Q972 86 942 93Q911 101 881 104Q851 106 813 109Q775 111 737 113Q699 116 661 117Q623 118 585 117Q547 115 509 111Q471 108 441 104Q410 100 372 96Q334 92 304 92Q273 91 243 93Q213 96 182 104Q152 111 127 124Q102 137 81 155Q61 173 46 200Q30 227 27 258Q24 289 34 319Q43 349 58 372Q73 395 90 412Q106 429 129 447Q152 466 175 481Q197 497 220 511Q243 525 266 539Q289 553 311 567Q334 582 357 598Q380 613 403 630Q425 648 447 666Q469 684 487 699Q505 714 526 733Q547 751 569 771Q591 790 609 805Q628 820 648 835Q669 851 697 866Q726 881 755 889Q785 896 818 897Q851 898 881 895Q911 892 949 887Q987 883 1018 880Q1048 877 1086 876Q1124 874 1162 873Q1200 872 1200 872M934 18Q911 36 881 45Q851 53 813 57Q775 60 737 60Q699 59 661 56Q623 53 592 49Q562 44 526 37Q491 30 458 24Q425 17 395 11Q365 5 349 2M18 439Q37 456 58 471Q78 486 102 501Q125 516 151 532Q176 547 202 562Q228 577 251 591Q273 605 296 620Q319 634 342 651Q365 668 384 683Q403 699 422 716Q441 733 462 754Q483 775 500 792Q516 810 535 830Q553 851 573 872Q592 893 609 910Q626 927 647 943Q668 960 699 972Q729 984 767 983Q805 982 835 975Q866 968 896 961Q927 954 964 948Q1002 942 1033 941Q1063 940 1094 943Q1124 945 1154 952Q1185 958 1192 960M23 521Q46 534 71 548Q96 562 124 577Q152 592 175 605Q197 618 220 632Q243 646 266 661Q289 677 311 695Q334 713 352 729Q369 744 390 766Q410 787 425 806Q441 824 456 845Q471 866 486 889Q501 912 516 939Q532 965 546 991Q561 1018 573 1041Q586 1063 601 1086Q616 1109 635 1128Q653 1148 682 1151Q711 1154 735 1140Q759 1125 779 1109Q799 1094 820 1078Q841 1063 868 1048Q895 1033 918 1024Q942 1014 972 1008Q1003 1001 1041 1002Q1078 1002 1108 1010Q1138 1018 1161 1029Q1185 1041 1192 1046M29 595Q58 608 82 619Q106 630 129 642Q152 654 176 669Q201 684 222 699Q244 714 266 733Q289 751 307 771Q326 790 343 813Q361 835 375 858Q388 881 399 906Q410 931 418 959Q426 987 429 1025Q433 1063 427 1094Q422 1124 409 1150Q395 1177 383 1188M151 1188Q122 1176 95 1165Q68 1154 41 1144Q15 1134 8 1132M895 1170Q904 1139 923 1119Q942 1098 965 1087Q987 1076 1025 1074Q1063 1072 1089 1083Q1116 1094 1135 1114Q1154 1134 1163 1159Q1173 1185 1173 1192M30 673Q61 683 84 694Q106 704 129 717Q152 730 175 747Q197 764 218 785Q238 805 254 828Q270 851 279 873Q289 896 291 934Q294 972 283 995Q272 1018 247 1033Q222 1048 187 1051Q152 1053 122 1048Q91 1043 61 1035Q30 1026 15 1021"/></svg>
<div id="note" role="status" hidden></div><div id="view"></div>
<div id="toast" role="status" hidden><span></span><button id="b-undo" data-a="undo">Undo</button></div>
<dialog id="dlg" aria-labelledby="dlgt"></dialog>`;
  const $ = (q) => root.querySelector(q);

  // ---------- state ----------
  let S = { team: 'My team', water: 90, start: localToday(), days: {} };
  let ready = false,
    gone = false,
    tab = 'entry',
    at = localToday(),
    cur = 'food',
    hist = [];
  let byHand = false,
    label = null, // which food's nutrition label is open
    span = 'day'; // nutrition facts for the day or the week
  const meal = { text: '', busy: false, error: '' };
  let L = null,
    leagueState = 'idle'; // the league as the server describes it
  const today = localToday,
    hour = () => new Date().getHours();
  const me = () => createScorer({ days: S.days, water: S.water, start: S.start, today: today() });
  const editable = (k) => isEditable(k, { start: S.start, today: today() });
  const lockLabel = () =>
    new Date(lockTime(mondayOf(today()))).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  // ---------- saving: one request at a time per day, newest wins ----------
  const pend = new Set(),
    busy = new Set();
  let saveTimer,
    told = false;
  function save(k) {
    pend.add(k);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 350);
  }
  async function send(k) {
    busy.add(k);
    try {
      await (k === 'profile'
        ? api.saveHealthProfile({ team: S.team, water: S.water, timeZone: timeZone() })
        : api.saveHealthDay(k, S.days[k]));
    } catch (e) {
      if (e.status === 409) note('That week is locked, so your last change wasn’t kept.');
      else if (e.status === 401) note('You’ve been signed out. Log in again to keep saving.');
      else {
        pend.add(k);
        if (!told) {
          told = true;
          note('Your last change hasn’t saved yet. Check your connection.');
        }
      }
    }
    busy.delete(k);
  }
  async function flush() {
    clearTimeout(saveTimer);
    const now = [...pend].filter((k) => !busy.has(k));
    now.forEach((k) => pend.delete(k));
    const work = Promise.all(now.map(send));
    trackSave(work);
    await work;
    if (gone) return;
    if (pend.size) saveTimer = setTimeout(flush, 4000);
    else if (told) {
      told = false;
      note();
    }
  }

  // ---------- shared pieces ----------
  const NAME = {
      food: 'Food',
      water: 'Water',
      sleep: 'Sleep',
      cardio: 'Cardio',
      strength: 'Strength',
      read: 'Reading',
      stretch: 'Stretch',
      screen: 'Screen',
      social: 'Social'
    },
    ORDER = Object.keys(NAME);
  const hm = (h) => Math.floor(h) + ' h' + (h % 1 ? ' ' + Math.round((h % 1) * 60) + ' min' : ''),
    mins = (m) => (m >= 60 ? hm(m / 60) : m + ' min');
  const say = (t, undo) => {
    const x = $('#toast');
    x.firstChild.textContent = t;
    x.lastChild.hidden = !undo;
    x.classList.toggle('solo', !undo);
    x.hidden = false;
    clearTimeout(say.t);
    say.t = setTimeout(() => (x.hidden = true), 5000);
  };
  const note = (t) => {
    const x = $('#note');
    x.hidden = !t;
    x.textContent = t || '';
  };
  const ico = (d, s = 24) =>
    `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const X = ico('<path d="M6 6l12 12M18 6L6 18"/>');
  const empty = (t, btn = '') => `<div class="empty"><p class="soft">${t}</p>${btn}</div>`;
  const progress = (k, d) => {
    const x = me().points(k);
    return {
      pts: x,
      food: x.food / 6,
      water: x.water / 2,
      sleep: x.sleep / 6,
      cardio: x.cardio / 9,
      strength: x.strength / 9,
      stretch: x.stretch / 2,
      read: Math.min(1, d.rd / 30),
      screen: x.screen,
      social: d.so == null ? 0 : Math.max(0, 1 - d.so / 180)
    };
  };
  const LAP =
    'M96 204H250C280 204 288 190 302 174C318 156 344 150 344 118C344 88 324 78 304 66C284 54 286 22 252 18C222 14 206 34 176 34C146 34 134 16 100 16C54 16 18 38 18 74C18 98 40 104 42 124C44 146 20 152 26 178C31 198 62 204 96 204Z';
  const lap = (v) => {
    v = clamp(v, 0, DAY_MAX);
    return `<svg viewBox="8 4 346 212" aria-hidden="true"><path class="road" d="${LAP}"/><path class="grid0" d="M96 194V214"/><path class="run" pathLength="36" d="${LAP}" stroke-dasharray="${v} 72" ${v ? '' : 'visibility="hidden"'}/><path class="car" pathLength="36" d="${LAP}" stroke-dasharray=".001 72" stroke-dashoffset="${-v}"/></svg>`;
  };
  // The food ring: one arc per part of the score, as long as the points it's
  // worth, filled as far as you've earned.
  function ring(parts) {
    const pt = (r, a) => (r * Math.sin(a)).toFixed(1) + ' ' + (-r * Math.cos(a)).toFixed(1),
      arc = (a, b, fill) =>
        `<path fill="${fill}" d="M${pt(26, a)}L${pt(48, a)}A48 48 0 0 1 ${pt(48, b)}L${pt(26, b)}A26 26 0 0 0 ${pt(26, a)}Z"/>`,
      turn = (Math.PI * 2) / 6;
    let from = 0,
      out = '';
    for (const { max, pts } of parts) {
      const a = from * turn + 0.035,
        b = (from + max) * turn - 0.035;
      out += arc(a, b, '#36423a');
      if (pts > 0.02) out += arc(a, a + (b - a) * (pts / max), '#fff');
      from += max;
    }
    return out;
  }

  // ---------- Entry ----------
  // Name, servings, typical nutrition facts
  const QUICK = [
      ['Eggs and toast', [1, 0, 0, 0, 0], [370, 23, 30, 2, 3, 17, 5, 520, 250]],
      ['Protein shake', [1, 0, 0, 0, 0], [150, 25, 6, 1, 1, 3, 1, 200, 0]],
      ['Greek yogurt', [1, 0, 0, 0, 0], [130, 17, 8, 0, 0, 4, 2, 60, 130]],
      ['Fruit', [0, 1, 0, 0, 0], [95, 1, 25, 4, 0, 0, 0, 1, 95]],
      ['Salad', [0, 2, 0, 0, 0], [120, 3, 12, 4, 1, 7, 1, 200, 100]],
      ['Oatmeal', [0, 0, 1, 0, 0], [160, 6, 28, 4, 0, 3, 1, 10, 160]],
      ['Chicken rice bowl', [1, 1, 0, 0, 0], [520, 36, 62, 4, 2, 13, 3, 850, 450]],
      ['Nuts', [0, 0, 0, 0, 1], [170, 6, 6, 3, 0, 15, 2, 1, 170]],
      ['Soda or sweets', [0, 0, 0, 1, 0], [180, 1, 40, 0, 36, 2, 1, 50, 0]],
      ['Fast food', [1, 0, 0, 1, 0], [550, 26, 45, 3, 7, 28, 10, 1050, 0]]
    ],
    FOODS = ['Protein', 'Fruit and veg', 'Fiber carbs', 'Treats', 'Healthy fats'],
    SHOWN = [0, 1, 2, 4, 3]; // treats last
  const picks = (a, l, cls = '', on) =>
    `<div class="grid ${cls}">${l.map(([v, t], i) => `<button class="btn" id="c-${a}-${i}" data-a="${a}:${v}"${on === undefined ? '' : ` aria-pressed="${on === v}"`}>${t}</button>`).join('')}</div>`;
  const adds = (a, l, main) =>
    `<div class="grid">${l.map(([v, t], i) => `<button class="btn${i === main ? ' cta' : ''}" id="c-${a}-${i}" data-a="${a}:${v}">${t}</button>`).join('')}</div>`;
  function short(c, d) {
    return {
      food: f1(plate(d.eats).pts) + ' of 6',
      water: Math.round(d.wa) + ' of ' + S.water + ' oz',
      sleep: d.sl == null ? 'Not logged' : hm(d.sl).replace(' min', ''),
      cardio: d.rest && !d.mv ? 'Rest day' : Math.min(d.mv, CARDIO_CAP) + ' of 90 min',
      strength: d.rest && !d.st ? 'Rest day' : d.st + ' of 45 min',
      stretch: d.fx + ' of 10 min',
      read: d.rd + ' of 30 min',
      screen: d.sc == null ? 'Not logged' : d.sc ? 'Under 4 h' : 'Over 4 h',
      social: d.so == null ? 'Not logged' : mins(d.so).replace(/( h \d+) min/, '$1')
    }[c];
  }
  const measure = (v, unit) => Math.round(v).toLocaleString() + (unit && ' ' + unit);
  const amount = (v, j) => measure(v, FACTS[j].unit);
  // One food's label, opened by tapping it.
  const foodLabel = (f, x) =>
    `<div class="facts">${FACTS.map((a, j) => `<div><span class="soft">${a.name}</span><strong>${amount(f[j], j)}</strong></div>`).join('')}<div><span class="soft">Fruit and veg</span><strong>${x.g[1]}</strong></div><div><span class="soft">Treats</span><strong>${x.g[3]}</strong></div>${x.f ? '' : '<p class="soft">Typical amounts, since this was added without details.</p>'}</div>`;
  const HELP = {
    protein: 'Protein is your biggest gap. Chicken, fish, eggs, Greek yogurt or a shake would help most.',
    fiber: 'Fiber is your biggest gap. Beans, oats, berries or whole grains would help most.',
    veg: 'Fruit and veg is your biggest gap. A big salad or two pieces of fruit would help most.',
    whole: 'Whole foods are your biggest gap. Eggs, fish, potatoes, beans, oats, nuts or fruit would help most.'
  };
  // Where the points came from: the day, or the average logged day this week.
  function foodPoints(d) {
    const days = (
        span === 'day'
          ? [d.eats]
          : weekDays(mondayOf(at))
              .filter((k) => k <= today() && S.days[k])
              .map((k) => me().get(k).eats)
              .filter((e) => e.length)
      ).map(plate),
      mean = (pick) => days.reduce((t, x) => t + pick(x), 0) / Math.max(1, days.length),
      parts = FOOD_PARTS.map((p, i) => ({
        ...p,
        amount: mean((x) => x.parts[i].amount),
        pts: mean((x) => x.parts[i].pts),
        limit: p.limit && (mean((x) => x.parts[i].limit) || p.limit)
      })),
      treats = mean((x) => x.treats),
      cost = mean((x) => x.cost),
      row = (p) => {
        const over = p.limit && Math.round(p.amount) > Math.round(p.limit),
          num = (v) => (p.unit ? measure(v, p.unit) : String(Math.round(v * 10) / 10)),
          note = p.goal
            ? `${num(p.amount)} of ${num(p.goal)}`
            : `${num(p.amount)}, ${over ? num(p.amount - p.limit) + ' over' : 'limit ' + num(p.limit)}`;
        return `<div class="fact"><div class="head"><span>${p.name}</span><span><span class="sm soft">${note}</span> <strong>${p.pts.toFixed(2)}</strong></span></div><span class="meter"><u style="width:${clamp((p.amount / (p.goal || p.limit)) * 100, 0, 100)}%"></u></span></div>`;
      },
      group = (title, list) =>
        `<div class="field"><div class="head"><h3>${title}</h3><span class="sm soft">${list.reduce((t, p) => t + p.pts, 0).toFixed(2)} of ${list.reduce((t, p) => t + p.max, 0)} points</span></div>${list.map(row).join('')}</div>`,
      enough = parts.filter((p) => p.goal),
      gap = enough.reduce((a, p) => (p.max - p.pts > a.max - a.pts ? p : a)),
      any = days.some((x) => x.totals[0] || x.parts.some((p) => p.amount));
    return `<div class="field" id="facts"><h3>How your food scored</h3>
    <div class="grid two">${[
      ['day', at === today() ? 'Today' : 'This day'],
      ['week', 'Week average']
    ]
      .map(([v, x]) => `<button class="btn" id="n-${v}" data-a="span:${v}" aria-pressed="${span === v}">${x}</button>`)
      .join('')}</div></div>${
      any || span === 'day'
        ? `${group('Get enough', enough)}${group(
            'Stay under',
            parts.filter((p) => p.limit)
          )}
    <div class="head"><span>Treats</span><span><span class="sm soft">${Math.round(treats * 10) / 10}, first is free</span> <strong>${cost ? '−' : ''}${cost.toFixed(2)}</strong></span></div>
    ${any ? `<p class="soft">${gap.max - gap.pts < 0.1 ? 'You’re getting enough of everything. Nice work.' : HELP[gap.id]}</p>` : ''}
    <p class="sm soft">“Stay under” points unlock as you get enough of the good stuff, so skipping meals never pays. Treats don’t count toward fiber, and only half their protein counts, if they have much.</p>`
        : empty('Nothing to average yet this week.')
    }`;
  }
  const fromPhone = (d) => {
    const k = { sleep: 'sl', cardio: 'mv', strength: 'st', stretch: 'fx', water: 'wa' }[cur];
    return k && d.au?.[k] && d.au[k] === d[k] && !d.rec ? '<p class="sm soft">Filled in from Apple Health.</p>' : '';
  };
  function panel(d, pr) {
    const p = pr.pts,
      h = (t, r) => `<div class="head"><h2>${t}</h2><span class="soft">${r}</span></div>`,
      pt = (v, m) => v + ' of ' + m;
    if (d.rec)
      return (
        h('Recovery day', '') +
        `<p class="soft">Today scores your usual average, so rest up. Turn it off below if you’d rather log.</p>`
      );
    if (cur === 'food') {
      const e = plate(d.eats),
        worth = d.eats.map((x, i) => plate(d.eats.slice(0, i + 1)).pts - plate(d.eats.slice(0, i)).pts);
      return (
        h('Food', pt(f1(p.food), 6)) +
        `<div class="field"><label for="i-meal">What did you eat?</label><textarea id="i-meal" rows="2" maxlength="300" enterkeyhint="done" placeholder="Chicken burrito bowl and an apple" aria-describedby="e-meal"></textarea></div>
    <p class="soft err" id="e-meal" role="alert"${meal.error ? '' : ' hidden'}>${esc(meal.error)}</p>
    <button class="btn cta" id="b-meal" data-a="eat"${meal.busy ? ' disabled' : ''}>${meal.busy ? 'Scoring your food' : 'Score it'}</button>
    <div class="plate"><svg viewBox="-50 -50 100 100" role="img" aria-label="Food score ${f1(p.food)} of 6">${ring(e.parts)}<text y="6.5" text-anchor="middle" font-size="19" font-weight="600" fill="currentColor">${f1(p.food)}</text></svg><div><div class="val">${amount(e.totals[0], 0)}</div><p class="sm soft">calories<br>${amount(e.totals[1], 1)} protein<br>${amount(e.totals[2], 2)} carbs<br>${amount(e.totals[5], 5)} fat</p></div></div>
    <div class="field"><h3>Eaten so far</h3>${
      d.eats.length
        ? `<div class="list">${d.eats
            .map((x, i) => {
              const f = factsOf(x),
                t = x.g[3],
                about = [
                  esc(x.t || ''),
                  f[1] && amount(f[1], 1) + ' protein',
                  f[3] && amount(f[3], 3) + ' fiber',
                  t && (t > 1 ? t + ' treats' : 'treat')
                ];
              return `<div><div class="item"><button class="what" id="l-${i}" data-a="label:${i}" aria-expanded="${label === i}">${esc(x.n)}<div class="sm soft">${about.filter(Boolean).join(', ')}</div><div class="sm more">${amount(f[0], 0)} calories${ico('<path d="M6 9l6 6 6-6"/>', 16)}</div></button><strong aria-label="${f1(worth[i])} points">${worth[i] > 0.04 ? '+' : ''}${f1(worth[i])}</strong><button class="icon" id="e-${i}" data-a="uneat:${i}" aria-label="Remove ${esc(x.n)}">${X}</button></div>${label === i ? foodLabel(f, x) : ''}</div>`;
            })
            .reverse()
            .join('')}</div>`
        : empty('Nothing yet. Describe a meal or a snack to start.')
    }</div>
    ${foodPoints(d)}
    <button class="btn" id="b-hand" data-a="hand" aria-expanded="${byHand}">${byHand ? 'Hide the buttons' : 'Add by hand'}</button>${
      byHand
        ? `<div class="grid serve">${SHOWN.map((j) => `<button class="btn" id="s-${j}" data-a="serve:${j}">${FOODS[j]}<small>+ 1</small></button>`).join('')}</div>
    <p class="sm soft">Protein is a palm, fruit and veg a fist, carbs a cupped hand, fats a thumb of oil or a small handful of nuts. Fiber carbs are whole grains, beans and potatoes that aren’t fried.</p>
    <div class="row">${QUICK.map(([n], i) => `<button class="btn" id="q-${i}" data-a="quick:${i}">${n}</button>`).join('')}</div>`
        : ''
    }
    <p class="sm soft">AI works out the foods and amounts, and the nutrition comes from USDA and restaurant data. Give amounts to be more exact. What you type here goes to an AI service.</p>`
      );
    }
    const V = (v, n, k, m, t) =>
      `<div class="item"><div><div class="val">${v}</div></div>${k ? `<button class="btn" id="c-${k}-m" data-a="${k}:${m}">${t}</button>` : ''}</div><p class="soft">${n}</p>`;
    const resting = (v) =>
      v > 0
        ? `Rest day. You’re scoring ${f1(v)}: your usual, or what you log if it’s higher.`
        : 'Rest scores your usual training. Log a few training days and this fills in.';
    if (cur === 'water')
      return (
        h('Water', pt(f1(p.water), 2)) +
        V(Math.round(d.wa) + ' oz', `Your target is ${S.water} oz. Points stop there.`, 'wa', -8, '− 8 oz') +
        adds(
          'wa',
          [
            [8, '+ 8 oz'],
            [16, '+ 16 oz'],
            [20, '+ 20 oz']
          ],
          1
        )
      );
    if (cur === 'cardio')
      return (
        h('Cardio', pt(f1(p.cardio), 9)) +
        V(
          Math.min(d.mv, CARDIO_CAP) + ' min',
          d.rest
            ? resting(p.cardio)
            : d.mv >= CARDIO_CAP
              ? 'That’s the most that counts in a day.'
              : 'Every 10 minutes earns 1 point, up to 90 minutes a day. Hard minutes, like running, count double.',
          'mv',
          -10,
          '− 10 min'
        ) +
        adds(
          'mv',
          [
            [10, '+ 10 min'],
            [20, '+ 20 min'],
            [30, '+ 30 min']
          ],
          1
        ) +
        `<div class="field"><h3>Hard effort</h3>${adds('mh', [
          [20, '+ 10 hard'],
          [40, '+ 20 hard'],
          [60, '+ 30 hard']
        ])}</div>`
      );
    if (cur === 'strength')
      return (
        h('Strength', pt(f1(p.strength), 9)) +
        V(
          d.st + ' min',
          d.rest
            ? resting(p.strength)
            : d.st >= STRENGTH_CAP
              ? 'That’s the most that counts in a day.'
              : 'Every 5 minutes earns 1 point, up to 45 minutes a day.',
          'st',
          -5,
          '− 5 min'
        ) +
        adds(
          'st',
          [
            [5, '+ 5 min'],
            [15, '+ 15 min'],
            [45, 'Full 45']
          ],
          1
        )
      );
    if (cur === 'sleep')
      return (
        h('Last night’s sleep', pt(f1(p.sleep), 6)) +
        V(d.sl == null ? 'Not logged' : hm(d.sl), 'Seven hours earns the full 4 points. Being on time adds 1 each.') +
        picks(
          'sl',
          [
            [6, '6 h'],
            [7, '7 h'],
            [8, '8 h'],
            [9, '9 h']
          ],
          'four',
          d.sl
        ) +
        picks(
          'sa',
          [
            [-0.25, '− 15 min'],
            [0.25, '+ 15 min']
          ],
          'two'
        ) +
        `<div class="list"><button class="item tog" id="g-bed" data-a="flip:bed" aria-pressed="${d.bed}"><span>In bed within 30 min of usual</span></button><button class="item tog" id="g-up" data-a="flip:up" aria-pressed="${d.up}"><span>Up within 30 min of usual</span></button></div>`
      );
    if (cur === 'stretch')
      return (
        h('Stretching', pt(f1(p.stretch), 2)) +
        V(
          d.fx + ' min',
          'Each minute earns 0.2, up to 10 a day. Hold each stretch 10 to 30 seconds. Yoga and mobility work count.',
          'fx',
          -5,
          '− 5 min'
        ) +
        adds(
          'fx',
          [
            [5, '+ 5 min'],
            [10, '+ 10 min']
          ],
          1
        )
      );
    if (cur === 'read')
      return (
        h('Reading', pt(f1(p.read), 1)) +
        V(d.rd + ' min', 'Books count, up to 30 minutes.', 'rd', -5, '− 5 min') +
        adds(
          'rd',
          [
            [5, '+ 5 min'],
            [15, '+ 15 min'],
            [30, '+ 30 min']
          ],
          1
        )
      );
    if (cur === 'screen')
      return (
        h('Total screen time', pt(f1(p.screen), 1)) +
        `<p class="soft">Check Screen Time in iPhone Settings tonight. A day under 4 hours on your phone is a bonus point.</p><div class="grid two"><button class="btn" id="k-1" data-a="sc:1" aria-pressed="${d.sc === true}">Under 4 hours</button><button class="btn" id="k-0" data-a="sc:0" aria-pressed="${d.sc === false}">Over 4 hours</button></div>`
      );
    return (
      h('Social media', f1(p.social) + ' today') +
      V(
        d.so == null ? 'Not logged' : mins(d.so),
        'Every 10 minutes costs 0.1. A day left blank counts as 5 hours.',
        'so',
        -10,
        '− 10 min'
      ) +
      adds(
        'so',
        [
          [10, '+ 10 min'],
          [30, '+ 30 min'],
          [60, '+ 1 hour']
        ],
        0
      ) +
      `<button class="btn" id="c-sn-0" data-a="sn:0" aria-pressed="${d.so === 0}">None today</button>`
    );
  }
  function entry() {
    const d = me().get(at),
      pr = progress(at, d),
      T = today(),
      lab = at === T ? 'Today' : at === addDays(T, -1) ? 'Yesterday' : weekday(at),
      tot = DAILY.reduce((a, c) => a + pr.pts[c], 0),
      bare = JSON.stringify(d) === JSON.stringify(blankDay());
    const canRec = d.rec || (at === T && hour() < 12 && Object.keys(S.days).some((k) => k < T)),
      chev = (x) => ico(`<path d="${x}"/>`),
      left = REST_MAX - me().restsIn(at);
    return `<div class="entry"><div class="left"><div class="card hero"><div class="bank"><div class="day"><button id="b-prev" data-a="move:-1" aria-label="Day before" ${editable(addDays(at, -1)) ? '' : 'disabled'}>${chev('M15 5l-7 7 7 7')}</button><strong>${lab}</strong><button id="b-next" data-a="move:1" aria-label="Day after" ${at < T ? '' : 'disabled'}>${chev('M9 5l7 7-7 7')}</button></div>${d.rec ? '' : `<button class="btn rest" id="g-rest" data-a="rest" aria-pressed="${!!d.rest}" ${left || d.rest ? '' : 'disabled'}>Rest day <span>${left} left</span></button>`}</div>
  <div class="lap">${lap(tot)}<div class="read"><div class="big">${f1(tot)}</div><div class="soft">${bare ? 'Tap a tile to start' : 'of ' + DAY_MAX + (at === T ? ' today' : ' that day')}</div><div class="sm"><strong>${f1(me().week(mondayOf(at)).total)}</strong> <span class="soft">${mondayOf(at) === mondayOf(T) ? 'this week' : 'that week'}</span></div></div></div></div>
  <div class="tiles">${ORDER.map((c) => `<button class="tile" id="l-${c}" data-a="cat:${c}" aria-pressed="${c === cur}"><b>${NAME[c]}</b><span>${short(c, d)}</span><i class="meter"><u style="width:${clamp(pr[c] * 100, 0, 100)}%"></u></i></button>`).join('')}</div></div>
  <div class="card" id="panel">${panel(d, pr)}${fromPhone(d)}${canRec ? `<button class="item tog" id="g-rec" data-a="flip:rec" aria-pressed="${!!d.rec}"><span>Sick or hurt? Take a recovery day</span></button>` : ''}</div></div>`;
  }

  // ---------- Matchup ----------
  const nameOf = (id) => (id ? (L.teams.find((t) => t.id === id)?.team ?? 'Former member') : 'League average');
  function versus(own, none) {
    const mine = L?.teams.find((t) => t.me),
      wk = `<h2>Week ${L ? L.week : Math.floor(daysBetween(mondayOf(S.start), mondayOf(today())) / 7) + 1}</h2>`,
      left = 6 - daysBetween(mondayOf(today()), today());
    const head = `<div class="head">${wk}<span class="soft">${left ? left + (left === 1 ? ' day' : ' days') + ' left' : 'Last day'}</span></div>`;
    const solo = (t, b) =>
      `<div class="card">${head}<div><strong>${esc(S.team)}</strong><div class="score">${f1(own.total)}</div></div>${empty(t, b)}</div>`;
    if (leagueState === 'error')
      return solo(
        'Your league can’t be reached right now. Your own score is up to date.',
        '<button class="btn" id="b-again" data-a="retry">Try again</button>'
      );
    if (!L)
      return solo(
        'Join a league to play someone each week.',
        '<button class="btn cta" id="b-find" data-a="tab:league">Create or join a league</button>'
      );
    if (mine.startsNextWeek) return solo('Your first game in this league starts Monday.');
    const g = L.games.find((x) => x.a === mine.id || x.b === mine.id);
    if (!g || (!g.b && g.theirs === null))
      return solo(
        'You’re the only team so far. Invite a friend and your first game starts right away.',
        '<button class="btn cta" id="b-inv" data-a="tab:league">Get the invite code</button>'
      );
    const foe = L.teams.find((t) => t.id === (g.a === mine.id ? g.b : g.a)),
      others = L.teams.filter((t) => !t.me && !t.startsNextWeek);
    const b = foe || {
      team: 'League average',
      score: g.theirs,
      projected: others.reduce((t, x) => t + x.projected, 0) / others.length
    };
    const pa = me().projected(mondayOf(today())),
      win = clamp(Math.round(100 / (1 + Math.exp(-(pa - b.projected) / (3 + 2.4 * Math.sqrt(left))))), 1, 99),
      dim = (x, y) => (x >= y ? '' : ' dimmer');
    return `<div class="card">${head}<div class="versus">${[
      [S.team, own.total, pa, b.score],
      [b.team, b.score, b.projected, own.total]
    ]
      .map(
        ([n, t, p, o]) =>
          `<div><strong>${esc(n)}</strong><div class="score${dim(t, o)}">${f1(t)}</div><div class="sm soft">Projected ${f1(p)}</div></div>`
      )
      .join(
        ''
      )}</div>${none ? empty('You haven’t logged anything this week. Your odds appear after your first entry.', '<button class="btn cta" id="b-first" data-a="go:sleep">Log last night’s sleep</button>') : `<div class="field"><div class="odds" aria-hidden="true"><u style="width:${win}%"></u><u style="flex:1"></u></div><strong>${win}% chance you win</strong></div>`}</div>`;
  }
  // Side by side with this week's opponent; on your own, against last week.
  function breakdown(a, prev) {
    const them = L?.opponentPoints;
    if (!them)
      return `<div class="card"><h2>Where your points came from</h2><div class="list"><div class="line p sm soft"><span></span><span class="r">Last week</span><span class="r">This week</span></div>${DAILY.map((c) => `<div class="line p"><span>${NAME[c]}</span><span class="r dimmer">${prev ? f1(prev[c]) : '–'}</span><span class="r">${f1(a[c])}</span></div>`).join('')}</div></div>`;
    const mine = L.teams.find((t) => t.me).id;
    const game = L.games.find((g) => g.a === mine || g.b === mine);
    const rival = nameOf(game.a === mine ? game.b : game.a);
    const cell = (x, y, side) =>
      `<span class="${side}${Math.round((x - y) * 10) < 0 ? ' dimmer' : ''}">${f1(x)}</span>`;
    return `<div class="card"><h2>Position by position</h2><div class="list"><div class="line m names soft"><span>${esc(S.team)}</span><span></span><span class="r">${esc(rival)}</span></div>${DAILY.map((c) => `<div class="line m">${cell(a[c], them[c], '')}<span class="c">${NAME[c]}</span>${cell(them[c], a[c], 'r')}</div>`).join('')}</div><p class="sm soft">You each see the other’s points here, not what was logged.</p></div>`;
  }
  function matchup() {
    const m = mondayOf(today()),
      a = me().week(m),
      av = me().usualWeek(m),
      none = !Object.keys(S.days).some((k) => k >= m),
      prev = addDays(m, -7) >= mondayOf(S.start) ? me().week(addDays(m, -7)) : null;
    const d = me().get(today()),
      P = [],
      pl = plate(d.eats),
      plus = (g, t, c) => g > 0.05 && P.push([g, t, c]);
    if (!d.rec) {
      const sL = d.rest ? 0 : Math.min(20, STRENGTH_CAP - d.st),
        cL = d.rest ? 0 : Math.min(20, CARDIO_CAP - d.mv);
      plus(sL / 5, `Do ${sL} minutes of strength`, 'strength');
      plus(cL / 10, `Move for ${cL} minutes`, 'cardio');
      plus(plate([...d.eats, { g: [1, 2, 1, 0, 0] }]).pts - pl.pts, 'Eat a full plate at your next meal', 'food');
      if (d.sl == null) plus(4, 'Log last night’s sleep', 'sleep');
      if (d.sc == null) plus(1, 'Finish under 4 hours of screen time', 'screen');
      plus((Math.min(1, (d.wa + 20) / S.water) - Math.min(1, d.wa / S.water)) * 2, 'Drink 20 ounces of water', 'water');
      plus(
        Math.max(0, 10 - d.fx) * 0.2,
        d.fx ? 'Finish your 10 minutes of stretching' : 'Stretch for 10 minutes',
        'stretch'
      );
      if (d.rd < 30) plus(0.5, 'Read for 15 minutes', 'read');
    }
    P.sort((x, y) => y[0] - x[0]);
    return `<div class="stack">${versus(a, none)}
  <div class="cols">${breakdown(a, prev)}<div class="stack"><div class="card"><h2>Your best plays right now</h2>${
    P.length
      ? `<div class="list">${P.slice(0, 3)
          .map(
            ([g, t, c], i) =>
              `<div class="item"><span class="gain">+${f1(g)}</span><span style="flex:1">${t}</span><button class="btn" id="p-${i}" data-a="go:${c}" aria-label="Log ${NAME[c]}">Log it</button></div>`
          )
          .join('')}</div>`
      : empty(
          d.rec
            ? 'Recovery is the play today. Your usual average is already counted.'
            : 'Nothing left to earn today. That’s a full lap.'
        )
  }</div>
  <div class="card"><h2>Game two: beat your average</h2>${av === null ? empty('This opens after your first full week, when you have an average to beat.') : `<p class="soft">${f1(a.total)} so far. Your usual week is ${f1(av)}.</p><i class="meter"><u style="width:${clamp(av > 0 ? (a.total / av) * 100 : 100, 0, 100)}%"></u></i>`}</div></div>
  </div>
  <div class="card"><div class="head"><h2>Your week, day by day</h2><strong>${f1(a.total)}</strong></div><div class="week">${Array.from(
    { length: 7 },
    (_, i) => {
      const k = addDays(m, i),
        on = k >= S.start && k <= today(),
        x = on ? me().points(k) : null,
        v = on ? DAILY.reduce((t, c) => t + x[c], 0) : 0;
      return `<button class="btn" id="d-${i}" data-a="open:${k}" ${on ? '' : 'disabled'} aria-label="${weekday(k)}, ${on ? f1(v) + ' of ' + DAY_MAX : 'not played'}"><span class="col"><u style="height:${clamp((v / DAY_MAX) * 100, 0, 100)}%"></u></span><b>${on ? f1(v) : '–'}</b><small>${weekday(k, 'short')}</small></button>`;
    }
  ).join('')}</div><p class="sm soft">${((z) => (z.length ? 'Resting: ' + z.join(', ') + '. ' : ''))(
    Array.from({ length: 7 }, (_, i) => addDays(m, i))
      .filter((k) => me().isRest(k))
      .map((k) => weekday(k))
  )}Tap a day to see or fix it.</p></div></div>`;
  }

  // ---------- League ----------
  function joinView() {
    return `<div class="cols"><div class="card"><h2>Join a friend’s league</h2><div class="field"><label for="i-code">Invite code</label><input type="text" id="i-code" maxlength="11" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD 2345"></div><p class="soft err" id="e-code" role="alert" hidden></p><button class="btn cta" id="b-join" data-a="joinLeague">Join league</button></div>
  <div class="card"><h2>Start your own</h2><div class="field"><label for="i-league">League name</label><input type="text" id="i-league" maxlength="32" autocomplete="off" placeholder="The roommates"></div><p class="soft err" id="e-league" role="alert" hidden></p><button class="btn" id="b-create" data-a="createLeague">Create league</button></div></div>
  <p class="sm soft">Your league sees your team name, scores and record. The team you play each week also sees your points in each category, like sleep and food. Nobody sees what you logged, your email or anything about your money.</p>`;
  }
  function leagueView() {
    if (leagueState === 'loading' && !L) return skeleton(3);
    if (leagueState === 'error' && !L)
      return `<div class="card"><h2>Your league can’t be reached</h2><p class="soft">Nothing is lost. Check your connection and try again.</p><button class="btn cta" id="b-again" data-a="retry">Try again</button></div>`;
    if (!L) return `<div class="stack">${joinView()}</div>`;
    const own = me().week(mondayOf(today())).total,
      score = (t) => (t.me ? own : t.score),
      rate = (t) => {
        const n = t.won + t.lost + t.tied;
        return n ? (t.won + t.tied / 2) / n : 0;
      };
    const st = [...L.teams].sort((x, y) => rate(y) - rate(x) || score(y) - score(x)),
      won = L.results.filter((x) => x.won).length,
      b = (t, v) => (t.me ? `<strong>${v}</strong>` : v);
    const bars = Array.from({ length: SEASON_WEEKS }, (_, i) => {
      const x = L.results.find((p) => p.week === i + 1),
        now = i + 1 === L.week;
      return [
        x ? (x.won ? 'won' : 'lost') : now ? 'now' : '',
        x || now ? clamp((x ? x.score : own) * 0.6, 24, 100) : 16,
        now
      ];
    });
    return `<div class="stack"><div class="card"><div class="head"><h2>${esc(L.name)}</h2><span class="soft">Week ${L.week} of ${SEASON_WEEKS}</span></div><div class="invite"><div><div class="sm soft">Invite code</div><div class="val code">${L.code.slice(0, 4)} ${L.code.slice(4)}</div></div><button class="btn cta" id="b-code" data-a="copyCode">Copy invite</button></div><p class="sm soft">${L.teams.length === 1 ? 'Send this to a friend. They sign up for Wealthline, open Health, then League.' : L.teams.length + ' of ' + L.maxMembers + ' teams. New teams start on Monday.'}</p></div>
  <div class="card"><div class="head"><h2>Your season</h2><span class="soft">${L.results.length ? won + ' of ' + L.results.length + ' won' : 'Just started'}</span></div><div class="field"><div class="run14" role="img" aria-label="Season: ${won} of ${L.results.length} weeks won">${bars.map(([c, h], i) => `<i class="${c}" style="height:${h}%;--i:${i}"></i>`).join('')}</div><div class="nums" aria-hidden="true">${bars.map((v, i) => (v[2] ? `<b>${i + 1}</b>` : `<span>${i + 1}</span>`)).join('')}</div></div><p class="sm soft">One bar per week. Taller is more points, white is a win.</p></div>
  <div class="cols"><div class="card"><h2>Standings</h2><div class="list"><div class="line s sm soft"><span>Team</span><span>Record</span><span class="r">This week</span></div>${st.map((t) => `<div class="line s"><span>${b(t, esc(t.team))}${t.startsNextWeek ? ' <span class="sm soft">starts Monday</span>' : ''}</span><span>${b(t, t.won + '–' + t.lost + (t.tied ? '–' + t.tied : ''))}</span><span class="r">${b(t, f1(score(t)))}</span></div>`).join('')}</div><p class="sm soft">Two games a week: one against a team, one against your own usual week.</p></div>
  <div class="stack"><div class="card"><h2>This week’s games</h2>${
    L.games.some((g) => g.b || g.theirs !== null)
      ? L.games
          .map((g) => {
            const A = L.teams.find((t) => t.id === g.a),
              B = g.b ? L.teams.find((t) => t.id === g.b) : { team: 'League average', score: g.theirs };
            return `<div>${[
              [A, B],
              [B, A]
            ]
              .map(
                ([x, y]) =>
                  `<div class="line g"><span>${b(x, esc(x.team))}</span><span class="r${score(x) >= score(y) ? '' : ' dimmer'}">${f1(score(x))}</span></div>`
              )
              .join('')}</div>`;
          })
          .join('')
      : empty('Games start as soon as a second team joins.')
  }</div>
  <div class="card"><h2>Your results</h2>${
    L.results.length
      ? `<div class="list">${[...L.results]
          .reverse()
          .slice(0, 6)
          .map(
            (x) =>
              `<div class="line g"><span><strong>${x.won === undefined ? 'Sat out' : x.won === null ? 'Tied' : x.won ? 'Won' : 'Lost'}</strong> <span class="soft">${x.won === undefined ? '' : (x.won === false ? 'to ' : x.won === null ? 'with ' : 'against ') + esc(x.against)}</span></span><span class="r">${f1(x.score)}${x.theirs === null ? '' : ' to ' + f1(x.theirs)}</span></div>`
          )
          .join('')}</div>`
      : empty(`No results yet. Your first one lands Monday at ${lockLabel()}.`)
  }</div></div></div></div>`;
  }
  async function loadLeague() {
    leagueState = 'loading';
    render();
    try {
      await flush();
      L = (await api.getLeague()).league;
      leagueState = 'ready';
    } catch {
      leagueState = 'error';
    }
    if (!gone) render();
  }
  async function leagueAction(btn, err, work) {
    const b = $(btn);
    if (b) {
      b.disabled = true;
    }
    try {
      L = (await work()).league;
      leagueState = 'ready';
      stage('turn');
      render();
    } catch (e) {
      if (b) b.disabled = false;
      const x = err && $(err);
      if (x) {
        x.textContent = e.message;
        x.hidden = false;
      } else say(e.message);
    }
  }

  // ---------- Settings ----------
  const RULES = [
    [
      'food',
      6,
      'Scored from the nutrition facts. Up to 1.25 each for 100 g of protein and 5 fruit and veg, and 1 each for 28 g of fiber and 1,200 calories of whole foods. Up to 0.75 for staying under 50 g of added sugar, 0.5 for 20 g of saturated fat and 0.25 for 2,300 mg of sodium. Those three unlock as you get enough of the first four, fade out by twice the limit, and the limits grow if you eat over 2,000 calories, not counting treats. Treats like fries, soda and alcohol earn nothing, except half their protein when they’re a real source of it. One treat is free, then 0.25 each.'
    ],
    ['cardio', 9, '1 for every 10 minutes, up to 90 minutes. Hard minutes count double.'],
    [
      'sleep',
      6,
      '4 for 7 hours, 1 less for each half hour short, with 15 minutes of grace. 1 for bed on time, 1 for up on time.'
    ],
    ['strength', 9, '1 for every 5 minutes, up to 45 minutes.'],
    ['water', 2, '0.2 for every tenth of your target, up to 2.'],
    ['stretch', 2, '0.2 for every minute, up to 10 minutes.'],
    ['read', 1, '0.5 for every 15 minutes, up to 30 minutes.'],
    ['screen', 1, '1 for a day under 4 hours on your phone.'],
    ['social', 0, 'Lose 0.1 for every 10 minutes. Skipped days count as 5 hours until you fill them in.']
  ];

  // ---------- Apple Health ----------
  // The key can't be read back later, so it's only here right after it's made.
  let syncKey = null;
  const lastSync = () =>
    S.sync?.at
      ? `<strong>Last sync ${new Date(S.sync.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</strong><p class="soft">${esc(S.sync.note).replace(/\n/g, '<br>')}</p>`
      : `<strong>${S.sync ? 'Waiting for your first sync' : 'Not connected'}</strong>`;
  const copyRow = (id, label, text) =>
    `<div class="field"><h3>${label}</h3><div class="item"><span class="long">${esc(text)}</span><button class="btn" id="${id}" data-a="copy:${esc(text)}">Copy</button></div></div>`;
  const steps = (title, list) =>
    `<div class="field"><h3>${title}</h3><ol class="soft">${list.map((x) => `<li>${x}</li>`).join('')}</ol></div>`;
  function connect() {
    return `<div class="card" id="connect"><h2>Connect Apple Health</h2><p class="soft">An iPhone shortcut can fill in your sleep, cardio, strength and stretching each day. Setup takes about 10 minutes, once. A number you type yourself always wins.</p>
  <div id="sync-last" role="status">${lastSync()}</div>
  ${
    syncKey
      ? `${copyRow('b-key', 'Your sync key', syncKey)}<p class="soft">Copy it now, because it’s only shown once. Keep it private: anyone with it can add numbers to your log.</p>`
      : `<button class="btn${S.sync ? '' : ' cta'}" id="b-sync" data-a="syncKey">${S.sync ? 'Make a new sync key' : 'Create my sync key'}</button><p class="soft err" id="e-sync" role="alert" hidden></p>`
  }
  ${copyRow('b-url', 'Sync address', location.origin + '/api/health-sync')}
  ${steps('1. Get ready', [
    'Garmin watch? In the Garmin Connect app, open the connected apps settings and turn on Apple Health.',
    'For workouts, install the free app <strong>Actions</strong> by Sindre Sorhus and open it once. It needs iOS 26 or later. Skip this for sleep only.',
    'Create your sync key above.'
  ])}
  ${steps('2. Read your sleep', [
    'In the Shortcuts app, tap + and name the shortcut Wealthline.',
    'Add <strong>Find Health Samples</strong>. Set the type to Sleep, then add a filter: Start Date is in the last 4 days.',
    'Add <strong>Repeat with Each</strong>.',
    'Inside the repeat, add <strong>Text</strong>. Put in Repeat Item three times with a | between each.',
    'Tap each Repeat Item to pick what it shows: <strong>Start Date | End Date | Value</strong>.',
    'For both dates, set Date Format to ISO 8601 and turn on the time.'
  ])}
  ${steps('3. Read your workouts', [
    'Below End Repeat, add <strong>Find Workout</strong> with the same filter: Start Date is in the last 4 days.',
    'Add another <strong>Repeat with Each</strong> for the workouts, with a <strong>Text</strong> inside.',
    'This time use <strong>Start Date | Duration | Type</strong>, with the date set to ISO 8601. End Date works too if you don’t see Duration.'
  ])}
  ${steps('4. Send it here', [
    'At the bottom, add <strong>Get Contents of URL</strong> and paste the sync address.',
    'Open its options. Set Method to POST and Request Body to JSON.',
    'Add a Text field named <strong>key</strong> and paste your sync key.',
    'Add a Text field named <strong>sleep</strong> and choose Repeat Results from the sleep repeat.',
    'Add a Text field named <strong>workouts</strong> and choose Repeat Results from the workout repeat.',
    'Add <strong>Show Notification</strong> with Contents of URL, then tap play and allow access. The notification says what arrived.'
  ])}
  ${steps('5. Run it every day', [
    'In Shortcuts, open Automation, tap + and choose Time of Day.',
    'Pick a time you’re usually on your phone, because Health can’t be read while it’s locked.',
    'Choose Run Immediately, then your Wealthline shortcut. Each sync covers three days, so a missed one catches up.'
  ])}
  <p class="soft">Walks, runs, rides and sports count as cardio, once per minute. Yoga and pilates count as stretching. For water, repeat part 2 with the type Water, use Start Date | Value | Unit, and name the field water. Food, reading, screen time and social media are still yours to log.</p>
  ${S.sync ? `<button class="btn" id="b-unsync" data-a="unsync">Disconnect my phone</button>` : ''}</div>
  <div class="card"><h2>Paste numbers instead</h2><div class="field"><label for="i-paste">Today’s numbers, one per line</label><textarea id="i-paste" rows="4" placeholder="sleep 7.5&#10;cardio 30&#10;strength 45&#10;stretch 10"></textarea></div><button class="btn" id="b-paste" data-a="paste">Add to today</button><p class="sm soft">Works with sleep, cardio, strength, stretch, water, reading and social.</p></div>`;
  }
  // Coming back to the page picks up whatever the phone sent in the meantime.
  async function refresh() {
    if (!S.sync || pend.size || busy.size) return;
    const edits = hist.length;
    try {
      const o = await api.getHealth();
      if (gone || !ready || !o.joined || pend.size || busy.size || hist.length !== edits) return;
      S.days = o.days;
      S.sync = o.sync;
      if (!typing()) render();
      if ($('#sync-last')) $('#sync-last').innerHTML = lastSync();
    } catch {
      // The next visit tries again.
    }
  }
  const redrawConnect = () => {
    if ($('#connect')) {
      const t = document.createElement('template');
      t.innerHTML = connect();
      $('#connect').replaceWith(t.content.querySelector('#connect'));
    }
  };

  function settings() {
    $('#dlg').innerHTML =
      `<div class="dh"><h2 id="dlgt">Health settings</h2><button class="icon" id="b-close" data-a="close" aria-label="Close settings">${X}</button></div><div class="db">
  <div class="card"><h2>How points work</h2><p class="soft">A perfect day is 36 points: 18 for habits and 18 for training. Your week is your seven days added up.</p>${RULES.map(([c, m, t]) => `<div><div class="head"><strong>${NAME[c]}</strong><strong>${m ? m + ' a day' : 'Only costs'}</strong></div><p class="soft">${t}</p></div>`).join('')}
  <div><strong>Fair play</strong><p class="soft">Weeks run Monday to Sunday and lock Monday at ${lockLabel()}, so you can fix a missed day until then. On a recovery day, called by noon, all your points use your usual average. Most sleep points breaks a tie.</p></div><div><strong>Rest days</strong><p class="soft">Take up to two a week. Cardio and strength score your usual training day from the last four weeks, and habits still count as normal.</p></div></div>
  <div class="card"><h2>Your setup</h2><div class="field"><label for="i-team">Team name</label><input type="text" id="i-team" maxlength="24" value="${esc(S.team)}" autocomplete="off"></div><div class="field"><h3>Daily water target</h3><div class="grid"><button class="btn" id="w-d" data-a="target:-5" aria-label="5 ounces less">− 5</button><strong id="w-v" class="c" style="align-self:center">${S.water} oz</strong><button class="btn" id="w-u" data-a="target:5" aria-label="5 ounces more">+ 5</button></div></div></div>
  ${connect()}
  ${
    L
      ? `<div class="card"><h2>${esc(L.name)}</h2>${
          L.owner
            ? `<p class="soft">You run this league. A new code stops the old one from working.</p><button class="btn" id="b-new" data-a="newCode">Get a new invite code</button>${L.teams
                .filter((t) => !t.me)
                .map(
                  (t) =>
                    `<div class="item"><span>${esc(t.team)}</span><button class="btn" data-a="kick:${t.id}">Remove</button></div>`
                )
                .join('')}`
            : ''
        }<button class="btn" id="b-leave" data-a="leaveLeague">Leave this league</button></div>`
      : ''
  }
  <div class="card"><h2>Your data</h2><p class="soft">What you log is saved to your Wealthline account and only you can see it. If you connect Apple Health, only the day’s totals are kept, such as hours slept and minutes trained. Food descriptions are also sent to an AI service to count the servings, without your name or email. If you’re in a league, it sees your team name, scores and record, and the team you play each week sees your points in each category. The export and delete options in Wealthline’s settings include Health.</p><button class="btn" id="b-wipe" data-a="wipe">Leave Health and erase my log</button></div>
  <p class="sm soft">This is for general wellness, not medical advice. Point values are our own, based on published health guidance. Nutrition facts are estimates. Fiber goals and limits are FDA daily values for a 2,000 calorie diet, so yours may differ. If tracking food ever stops feeling good, skip it and talk with someone you trust.</p></div>`;
    if (!$('#dlg').open) $('#dlg').showModal();
    $('#dlg').scrollTop = 0;
  }

  // ---------- drawing ----------
  const skeleton = (n) =>
    `<div class="stack" role="status" aria-label="Loading">${Array.from({ length: n }, () => '<div class="sk" style="height:176px"></div>').join('')}</div>`;
  // Redraws change what's on the page in place. Swapping the whole view out makes
  // Safari lose its scroll position, which threw people to the top on every tap.
  let drawn = null;
  function patch(view, html) {
    const next = document.createElement('template');
    next.innerHTML = html;
    sync(view, next.content);
  }
  function sync(from, to) {
    const want = [...to.childNodes];
    while (from.childNodes.length > want.length) from.lastChild.remove();
    want.forEach((b, i) => {
      const a = from.childNodes[i];
      if (!a) from.append(b);
      else if (a.nodeName !== b.nodeName || a.id !== b.id) a.replaceWith(b);
      else if (b.nodeType !== 1) {
        if (a.data !== b.data) a.data = b.data;
      } else {
        for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
        for (const { name, value } of b.attributes) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
        if (a.nodeName !== 'TEXTAREA') sync(a, b);
      }
    });
  }
  const typing = () => /^(INPUT|TEXTAREA)$/.test(root.activeElement?.tagName || '');
  function render() {
    if (!ready || gone) return;
    const f = root.activeElement?.id;
    if (at > today() || !editable(at)) at = today();
    const was = glance();
    const html = tab === 'entry' ? entry() : tab === 'matchup' ? matchup() : leagueView();
    if (drawn === tab) patch($('#view'), html);
    else $('#view').innerHTML = html;
    drawn = tab;
    const box = $('#i-meal');
    if (box && box.value !== meal.text) box.value = meal.text;
    glow(was);
    if (f && f !== 'b-undo' && root.activeElement?.id !== f) root.getElementById(f)?.focus({ preventScroll: true });
  }
  // After a tap, show what changed: the score counts, the bar and the lap move from where they were.
  const still = () => matchMedia('(prefers-reduced-motion:reduce)').matches || !Element.prototype.animate;
  const glance = () => ({
    at: glance.at,
    v: parseFloat($('.hero .big')?.textContent.replace('−', '-')),
    w: [...root.querySelectorAll('.tile .meter u')].map((u) => u.style.width)
  });
  const drive = (a, b, ms) => {
    const q = (v) => clamp(v, 0, DAY_MAX),
      o = { duration: ms, easing: 'cubic-bezier(.3,.6,.2,1)' },
      run = $('.lap .run'),
      car = $('.lap .car');
    if (!run) return;
    run.animate([{ strokeDasharray: q(a) + ' 72' }, { strokeDasharray: q(b) + ' 72' }], o);
    car.animate([{ strokeDashoffset: -q(a) }, { strokeDashoffset: -q(b) }], o);
  };
  const count = (el, a, b, ms) => {
    const t0 = performance.now(),
      run = (count.run = {}), // a newer count takes over
      go = (t) => {
        if (!el.isConnected || count.run !== run) return;
        const q = clamp((t - t0) / ms, 0, 1);
        el.textContent = f1(a + (b - a) * (1 - (1 - q) ** 3));
        if (q < 1) requestAnimationFrame(go);
      };
    requestAnimationFrame(go);
  };
  function glow(was) {
    glance.at = tab === 'entry' ? at : null;
    const el = $('.hero .big');
    if (!el || still()) return;
    const b = parseFloat(el.textContent.replace('−', '-'));
    if ($('#view').classList.contains('dawn')) {
      count(el, 0, b, 1200);
      drive(0, b, 1200);
      return;
    }
    if (was.at !== at || isNaN(was.v)) return;
    const o = { duration: 500, easing: 'cubic-bezier(.2,.7,.2,1)' };
    if (b !== was.v) {
      count(el, was.v, b, 600);
      drive(was.v, b, 600);
    }
    root
      .querySelectorAll('.tile .meter u')
      .forEach((u, i) => was.w[i] !== u.style.width && u.animate([{ width: was.w[i] }, { width: u.style.width }], o));
  }

  const stage = (c) => {
    const v = $('#view');
    v.classList.remove('dawn', 'turn');
    void v.offsetWidth;
    v.classList.add(c);
    clearTimeout(stage.t);
    stage.t = setTimeout(() => v.classList.remove(c), 1700);
  };
  function showTab(t) {
    if (!TABS.includes(t)) return;
    const moved = t !== tab;
    if (moved) stage('turn');
    tab = t;
    $('#toast').hidden = true;
    if (moved) window.scrollTo(0, 0);
    onTab(t);
    render();
    if (moved && t !== 'entry') loadLeague();
  }

  // ---------- actions ----------
  function edit(label, fn, k = at) {
    if (!editable(k)) return;
    const before = S.days[k] ? structuredClone(S.days[k]) : null,
      d = me().get(k);
    d.eats = [...d.eats];
    fn(d);
    if (JSON.stringify(d) === JSON.stringify(before ?? blankDay())) {
      say('Already at the limit');
      return;
    }
    hist.push([k, before]);
    S.days[k] = d;
    save(k);
    render();
    say(label, true);
  }
  const stamp = () => (at === today() ? new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');
  const bump = (k, max) => (v) => (d) => {
    d[k] = clamp((d[k] ?? 0) + +v, 0, max);
  };
  const sure = (id, text) => {
    const x = $(id);
    if (x.dataset.sure) return true;
    x.dataset.sure = '1';
    x.textContent = text;
    return false;
  };
  const A = {
    tab: showTab,
    cat: (c) => {
      if (!NAME[c]) return;
      cur = c;
      render();
      const p = $('#panel');
      if ($('#view').clientWidth < 760 && p && p.getBoundingClientRect().top > innerHeight * 0.55)
        p.scrollIntoView({ block: 'end', behavior: still() ? 'auto' : 'smooth' });
    },
    go: (c) => {
      cur = c;
      at = today();
      showTab('entry');
      A.cat(c);
    },
    move: (n) => {
      label = null;
      at = addDays(at, +n);
      render();
    },
    open: (k) => {
      label = null;
      at = k;
      showTab('entry');
    },
    serve: (j) =>
      edit(FOODS[j] + ' added', (d) =>
        d.eats.push({ n: FOODS[j], g: FOODS.map((_, x) => (x == j ? 1 : 0)), t: stamp() })
      ),
    quick: (i) =>
      edit(QUICK[i][0] + ' added', (d) => d.eats.push({ n: QUICK[i][0], g: QUICK[i][1], t: stamp(), f: QUICK[i][2] })),
    label: (i) => {
      label = label === +i ? null : +i;
      render();
    },
    span: (v) => {
      span = v;
      render();
    },
    hand: () => {
      byHand = !byHand;
      render();
    },
    eat: async () => {
      const text = meal.text.trim(),
        k = at,
        t = stamp();
      if (meal.busy) return;
      if (!text) {
        meal.error = 'Type what you ate first.';
        render();
        $('#i-meal').focus();
        return;
      }
      meal.busy = true;
      meal.error = '';
      $('#i-meal').blur(); // puts the phone keyboard away so the result is in view
      render();
      try {
        const { items } = await api.scoreFood(text);
        meal.busy = false;
        if (gone || !ready) return;
        if (meal.text.trim() === text) meal.text = '';
        const was = plate(me().get(k).eats).pts,
          pts = plate([...me().get(k).eats, ...items]).pts - was;
        edit(
          `${items.length > 1 ? items.length + ' foods' : 'Food'} added, ${pts > 0.04 ? '+' : ''}${f1(pts)}`,
          (d) => d.eats.push(...items.map((x) => ({ ...x, t }))),
          k
        );
      } catch (e) {
        meal.busy = false;
        if (gone || !ready) return;
        meal.error = e.status ? e.message : 'Can’t reach Wealthline. Check your connection and try again.';
        if (e.status !== 400 && e.status !== 422) byHand = true;
        render();
      }
    },
    uneat: (i) => {
      label = null;
      edit('Removed', (d) => d.eats.splice(+i, 1));
    },
    wa: (v) => edit('Water updated', bump('wa', 400)(v)),
    mv: (v) => edit('Cardio updated', bump('mv', CARDIO_CAP)(v)),
    mh: (v) => edit('Cardio updated', bump('mv', CARDIO_CAP)(v)),
    st: (v) => edit('Strength updated', bump('st', STRENGTH_CAP)(v)),
    fx: (v) => edit('Stretching updated', bump('fx', 60)(v)),
    rd: (v) => edit('Reading updated', bump('rd', 180)(v)),
    so: (v) => edit('Social media updated', bump('so', 960)(v)),
    sn: () =>
      edit('Zero social media. Nice', (d) => {
        d.so = 0;
      }),
    sl: (v) =>
      edit('Sleep logged', (d) => {
        d.sl = +v;
      }),
    sa: (v) =>
      edit('Sleep updated', (d) => {
        d.sl = clamp((d.sl ?? 7) + +v, 0, 14);
      }),
    sc: (v) =>
      edit('Screen time logged', (d) => {
        d.sc = v === '1';
      }),
    flip: (k) =>
      edit('Updated', (d) => {
        d[k] = !d[k];
        if (k === 'bed' || k === 'up') d.sl ??= 7;
      }),
    rest: () => {
      const on = !!me().get(at).rest;
      if (!on && me().restsIn(at) >= REST_MAX) {
        say('Both rest days are used this week');
        return;
      }
      edit(on ? 'Rest day off' : 'Rest day on', (d) => {
        if (on) delete d.rest;
        else d.rest = true;
      });
    },
    undo: () => {
      const h = hist.pop();
      if (!h) return;
      label = null;
      at = h[0];
      S.days[at] = h[1] ?? blankDay();
      save(at);
      render();
      say('Undone');
    },
    close: () => $('#dlg').close(),
    target: (n) => {
      S.water = clamp(S.water + +n, 40, 160);
      $('#w-v').textContent = S.water + ' oz';
      save('profile');
      render();
    },
    paste: () => {
      const v = {};
      for (const [, k, n] of $('#i-paste').value.matchAll(
        /(sleep|cardio|strength|stretch|water|reading|social)[^\d\n]*([\d][\d,.]*)/gi
      ))
        v[k.toLowerCase()] = parseFloat(n.replace(/,/g, ''));
      if (!Object.keys(v).length) {
        $('#i-paste').focus();
        say('No numbers found. Try “sleep 7.5” on its own line');
        return;
      }
      at = today();
      $('#dlg').close();
      if (tab !== 'entry') showTab('entry');
      edit('Numbers added to today', (d) => {
        if ('sleep' in v) d.sl = clamp(Math.round(v.sleep * 4) / 4, 0, 14);
        if ('cardio' in v) d.mv = clamp(Math.round(v.cardio), 0, CARDIO_CAP);
        if ('strength' in v) d.st = clamp(Math.round(v.strength), 0, 45);
        if ('stretch' in v) d.fx = clamp(Math.round(v.stretch), 0, 60);
        if ('water' in v) d.wa = clamp(v.water, 0, 400);
        if ('reading' in v) d.rd = clamp(Math.round(v.reading), 0, 180);
        if ('social' in v) d.so = clamp(Math.round(v.social), 0, 960);
      });
    },
    syncKey: async () => {
      if (S.sync && !sure('#b-sync', 'Tap again. Your old key will stop working')) return;
      const b = $('#b-sync');
      b.disabled = true;
      try {
        syncKey = (await api.newHealthSyncKey()).key;
        S.sync ??= { at: null, note: null };
        redrawConnect();
        $('#b-key').focus();
      } catch (e) {
        b.disabled = false;
        $('#e-sync').textContent = e.status
          ? e.message
          : 'Can’t reach Wealthline. Check your connection and try again.';
        $('#e-sync').hidden = false;
      }
    },
    unsync: async () => {
      if (!sure('#b-unsync', 'Tap again to disconnect')) return;
      try {
        await api.removeHealthSyncKey();
        S.sync = syncKey = null;
        redrawConnect();
      } catch {
        $('#b-unsync').textContent = 'That didn’t work. Try again';
      }
    },
    copy: (text) => {
      const b = [...root.querySelectorAll('[data-a]')].find((x) => x.dataset.a === 'copy:' + text);
      (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(
        () => (b.textContent = 'Copied'),
        () => (b.textContent = 'Hold the text to copy')
      );
    },
    retry: loadLeague,
    joinLeague: () => leagueAction('#b-join', '#e-code', () => api.joinLeague($('#i-code').value)),
    createLeague: () => leagueAction('#b-create', '#e-league', () => api.createLeague($('#i-league').value)),
    copyCode: () => {
      const t = `Join my health league "${L.name}" on ${location.origin}. Open Health, then League, and enter ${L.code}.`;
      (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(
        () => say('Invite copied'),
        () => say('Your code is ' + L.code)
      );
    },
    newCode: async () => {
      await leagueAction('#b-new', null, api.newLeagueCode);
      settings();
      say('New code ready');
    },
    kick: async (id) => {
      const b = root.querySelector(`[data-a="kick:${id}"]`);
      if (!b.dataset.sure) {
        b.dataset.sure = '1';
        b.textContent = 'Tap again to remove';
        return;
      }
      await leagueAction(null, null, () => api.removeFromLeague(id));
      settings();
    },
    leaveLeague: async () => {
      if (!sure('#b-leave', 'Tap again to leave')) return;
      await leagueAction('#b-leave', null, api.leaveLeague);
      $('#dlg').close();
    },
    wipe: async () => {
      if (!sure('#b-wipe', 'Tap again to erase everything')) return;
      const b = $('#b-wipe');
      b.disabled = true;
      pend.clear();
      clearTimeout(saveTimer);
      try {
        await api.leaveHealth();
      } catch (e) {
        b.disabled = false;
        b.textContent = 'That didn’t work. Try again';
        return;
      }
      $('#dlg').close();
      S = { team: 'My team', water: 90, start: today(), days: {} };
      L = syncKey = null;
      hist = [];
      welcome();
    },
    start: async () => {
      const b = $('#b-start');
      b.disabled = true;
      try {
        open(await api.joinHealth({ team: $('#h-team').value, timeZone: timeZone() }));
      } catch (e) {
        b.disabled = false;
        const x = $('#e-start');
        x.textContent = e.message;
        x.hidden = false;
      }
    },
    reload: () => load()
  };

  function welcome() {
    ready = false;
    drawn = null;
    Object.assign(meal, { text: '', busy: false, error: '' });
    tab = 'entry';
    onReady(false);
    $('#view').innerHTML =
      `<div class="hello"><div class="lap">${lap(DAY_MAX)}<div class="read"><div class="big">36.0</div><div class="soft">A perfect day</div></div></div><div class="stack"><h2>Your health is wealth too</h2><p class="soft">Log your day in a few taps, score up to 36 points, and play your friends each week. Only you can see what you log.</p><div class="field"><label for="h-team">Name your team</label><input type="text" id="h-team" maxlength="24" autocomplete="off" placeholder="My team"></div><p class="soft err" id="e-start" role="alert" hidden></p><button class="btn cta" id="b-start" data-a="start">Join Health</button></div></div>`;
  }
  function open(o) {
    S = { team: o.team, water: o.water, start: o.start > today() ? today() : o.start, days: o.days, sync: o.sync };
    ready = true;
    at = today();
    onReady(true);
    onTab(tab);
    stage('dawn');
    render();
    if (tab !== 'entry') loadLeague();
  }
  async function load() {
    $('#view').innerHTML = skeleton(2);
    try {
      const o = await api.getHealth();
      if (gone) return;
      if (o.joined) open(o);
      else welcome();
    } catch {
      if (!gone)
        $('#view').innerHTML =
          '<div class="card"><h2>Your health log can’t be reached</h2><p class="soft">Nothing is lost. Check your connection and try again.</p><button class="btn cta" id="b-re" data-a="reload">Try again</button></div>';
    }
  }

  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-a]');
    if (!t || t.disabled) return;
    const [a, ...rest] = t.dataset.a.split(':');
    if (!ready && !['start', 'reload'].includes(a)) return;
    A[a]?.(rest.join(':'));
  });
  root.addEventListener('input', (e) => {
    if (e.target.id === 'i-meal') meal.text = e.target.value;
    if (e.target.id === 'i-team') {
      S.team = e.target.value.trim() || 'My team';
      save('profile');
      if (L) L.teams.find((t) => t.me).team = S.team;
      render();
    }
  });
  root.addEventListener('keydown', (e) => {
    const a = { 'h-team': 'start', 'i-code': 'joinLeague', 'i-league': 'createLeague', 'i-meal': 'eat' }[e.target.id];
    if (e.key !== 'Enter' || !a || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    A[a]();
  });
  let seen = today();
  const wake = (e) => {
    if (document.hidden) {
      if (pend.size) flush();
      return;
    }
    if (!ready) return;
    if (e?.type === 'visibilitychange') refresh();
    if (typing()) return;
    if (seen !== today()) {
      if (at === seen) at = today();
      seen = today();
      render();
    } else if (tab !== 'entry' && !$('#dlg').open) loadLeague();
  };
  const ticker = setInterval(wake, 6e4);
  document.addEventListener('visibilitychange', wake);
  load();

  return {
    setTab: showTab,
    openSettings: () => ready && settings(),
    destroy() {
      if (pend.size) flush();
      gone = true;
      clearInterval(ticker);
      clearTimeout(saveTimer);
      document.removeEventListener('visibilitychange', wake);
      host.remove();
    }
  };
}

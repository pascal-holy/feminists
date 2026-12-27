/*!
 * Feminists — timeline explorer
 * Vanilla JS, no dependencies, no build step; works from file://.
 * Data: data/feminists.js (generated from historic_feminists.xlsx by scripts/xlsx_to_json.py).
 */
(() => {
  'use strict';

  const DATA = Array.isArray(window.FEMINISTS) ? window.FEMINISTS : [];
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  /** Tiny DOM builder: el('li', {class: 'x', '--y': '3px'}, child, 'text'). */
  function el(tag, attrs, ...kids) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k.startsWith('--')) node.style.setProperty(k, v);
      else node.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return node;
  }
  const SVG_NS = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs, text) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
    if (text != null) node.textContent = text;
    return node;
  }

  const fold = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const slug = (s) => fold(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const fmtYear = (y) => (y < 0 ? `${Math.round(-y)} BCE` : `${Math.round(y)}`);
  const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

  /* ------------------------------------------------------------------ *
   * Configuration
   * ------------------------------------------------------------------ */
  const PRESENT = new Date().getFullYear();

  // Timeline geometry (px). The vertical rhythm lives in CSS custom properties.
  const CARD_W = 228;
  const CARD_GAP = 22;
  const LANES = 4;          // two above the axis, two below
  const LANE_GAP = 12;      // vertical gap between rows of cards
  const LANE_MIN = 104;     // a card row gets at least this much height
  const LANE_MAX = 216;
  const STEM = 14;          // shortest stem, card to axis
  const AXIS_H = 46;
  const MIN_BAND_W = 300;
  const PAD_X = 160;
  const LINEAR_MAX = 10;    // periods with more people than this get one equal slot per person
  const SHIFT_OK = 80;      // a card may be pushed this far off its true year before the period is widened
  const TAIL_PPY = 8;       // px per year for the empty years after the last birth in a crowded period
  const TAIL_PER_EVENT = 90; // ... and at least this much per milestone in those years

  // The era labels are the workbook's; keys and short labels are ours.
  const ERAS = {
    'Antiquity & medieval (pre-1500)':           { key: 'antiquity',     short: 'Antiquity' },
    'Early modern & Enlightenment (1500–1800)': { key: 'enlightenment', short: 'Enlightenment' },
    'First wave (19th–early 20th c.)':          { key: 'first-wave',    short: 'First wave' },
    'Interwar & mid-20th c. (1918–1960)':       { key: 'interwar',      short: 'Interwar' },
    'Second wave (1960s–1980s)':                { key: 'second-wave',   short: 'Second wave' },
    'Third wave (1990s–2000s)':                 { key: 'third-wave',    short: 'Third wave' },
    'Fourth wave / contemporary (2010s–)':      { key: 'fourth-wave',   short: 'Fourth wave' },
  };

  // The axis is the year of birth. Each period gets its own scale, so the
  // crowded nineteenth and twentieth centuries stay readable.
  const PERIODS = [
    { key: 'antiquity',    label: 'Before 1 CE', short: 'Antiquity',  from: -2400, to: 1,           ll: 0.07 },
    { key: 'medieval',     label: '1 – 1500',    short: '1 – 1500',  from: 1,     to: 1500,        ll: 0.11 },
    { key: 'early-modern', label: '1500 – 1700', short: '1500 – 1700', from: 1500, to: 1700,       ll: 0.09 },
    { key: 'eighteenth',   label: '1700 – 1800', short: '1700 – 1800', from: 1700, to: 1800,       ll: 0.11 },
    { key: 'modern',       label: `1800 – ${PRESENT}`, short: `1800 – ${PRESENT}`, from: 1800, to: PRESENT + 1, ll: 0.62 },
  ];
  const periodOf = (year) => PERIODS.reduce((k, pd) => (year >= pd.from ? pd.key : k), PERIODS[0].key);
  const ordinal = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
  const centuryLabel = (year) => (year < 0 ? `${ordinal(Math.ceil(-year / 100))} century BCE` : `${ordinal(Math.floor((year - 1) / 100) + 1)} century`);

  /* ------------------------------------------------------------------ *
   * Data
   * ------------------------------------------------------------------ */
  const people = DATA.map((d) => {
    const era = ERAS[d.era] || { key: slug(d.era), short: d.era };
    const living = d.status === 'Living' || /^living/i.test(d.note || '');
    const words = d.name.split(/\s+/);
    return {
      ...d,
      eraKey: era.key,
      eraShort: era.short,
      regionKey: slug(d.region),
      categoryKey: slug(d.category),
      statusKey: d.status === 'Living' ? 'living' : /^Deceased/.test(d.status) ? 'deceased' : 'unknown',
      approx: d.birth == null,             // no birth year in the source
      year: d.birth,                       // position on the axis
      end: d.death ?? (living ? PRESENT : null),
      initials: (words.length > 1 ? words[0][0] + words[words.length - 1][0] : words[0].slice(0, 2)).toUpperCase(),
      hay: fold([d.name, d.place, d.region, d.category, d.era, d.focus, d.works, d.why].join(' ')),
    };
  });

  // People without a recorded birth year are placed at the middle of the
  // century their note names, or else at the median birth year of their era.
  for (const p of people) {
    if (!p.approx) continue;
    const century = /(\d+)(?:st|nd|rd|th) century/i.exec(p.note || '');
    const peers = people.filter((o) => o.eraKey === p.eraKey && !o.approx).map((o) => o.birth);
    p.year = century ? (Number(century[1]) - 1) * 100 + 50 : peers.length ? median(peers) : 1900;
  }
  people.sort((a, b) => a.year - b.year || a.id - b.id);
  for (const p of people) {
    p.period = periodOf(p.year);
    p.centuryLabel = p.century || centuryLabel(p.year);
  }
  const byId = new Map(people.map((p) => [p.id, p]));

  // Options for the filter menus: eras in chronological order, the rest by size.
  const tally = (key) => people.reduce((m, p) => m.set(p[key], (m.get(p[key]) || 0) + 1), new Map());
  const optionsByCount = (key, label) => {
    const n = tally(key);
    return [...n.keys()].sort((a, b) => n.get(b) - n.get(a)).map((v) => ({ value: v, label: people.find((p) => p[key] === v)[label] }));
  };
  const eraLabels = [...Object.keys(ERAS).filter((l) => people.some((p) => p.era === l)), ...new Set(people.map((p) => p.era).filter((l) => !ERAS[l]))];
  const eraOptions = eraLabels.map((label) => ({ value: ERAS[label]?.key || slug(label), label, era: true }));
  const FACETS = {
    era: { label: 'Era', options: eraOptions },
    region: { label: 'Region', options: optionsByCount('regionKey', 'region') },
    category: { label: 'Category', options: optionsByCount('categoryKey', 'category') },
    status: { label: 'Status', options: [{ value: 'living', label: 'Living' }, { value: 'deceased', label: 'Deceased' }, { value: 'unknown', label: 'Not recorded' }] },
  };
  const FACET_KEYS = Object.keys(FACETS);

  /* ------------------------------------------------------------------ *
   * Milestones (dated turning points from the workbook's Milestones sheet)
   * ------------------------------------------------------------------ */
  const milestones = (window.MILESTONES || []).map((m) => {
    const era = ERAS[m.era] || { key: slug(m.era), short: m.era };
    return { ...m, eraKey: era.key, eraShort: era.short, regionKey: m.region && m.region !== 'Global' ? slug(m.region) : '' };
  });
  const milestoneById = new Map(milestones.map((m) => [m.id, m]));

  /* ------------------------------------------------------------------ *
   * State and DOM
   * ------------------------------------------------------------------ */
  const state = {
    q: '',
    terms: [],
    era: new Set(), region: new Set(), category: new Set(), status: new Set(),
    view: 'timeline',
    selected: null,          // person shown in the panel
    selectedEvent: null,     // or a milestone
    milestones: true,        // show milestones on the timeline / lifelines
    visible: people,
    visibleEvents: [],
    contempAll: false,
  };

  // Not enough room for the horizontal timeline: narrow screens and short windows.
  const mqCompact = window.matchMedia('(max-width: 760px), (max-height: 640px)');
  const mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const isCompact = () => mqCompact.matches;
  const smooth = () => (mqReduce.matches ? 'auto' : 'smooth');

  const explorer = $('#explorer');
  const pin = $('#pin');
  const controls = $('#controls');
  const searchInput = $('#search');
  const track = $('#track');
  const canvas = $('#canvas');
  const bandsEl = $('#bands');
  const axisEl = $('#axis');
  const cardsList = $('#cards');
  const emptyEl = $('#empty');
  const mmSvg = $('#mm-svg');
  const mmRange = $('#mm-range');
  const viewTimeline = $('#view-timeline');
  const viewLifelines = $('#view-lifelines');
  const llAxis = $('#ll-axis');
  const llScale = $('#ll-scale');
  const llFlags = $('#ll-flags');
  const llBody = $('#ll-body');
  const rail = $('#rail');
  const evGuide = el('div', { class: 'ev-guide', 'aria-hidden': 'true' });
  const detail = $('#detail');
  const detailBody = $('#detail-body');
  const announcer = $('#announcer');

  const cardEls = new Map();   // id -> <li>
  const avatarEls = new Map(); // id -> avatar; it receives its <img> once the portrait is known
  const dotEls = new Map();    // id -> axis dot
  const rowEls = new Map();    // id -> lifelines row
  let layoutNow = null;        // current timeline layout
  let mmView = null;           // viewport rectangle in the minimap
  let mmScale = 1;
  let firstRender = true;
  let scrollLen = 0;            // how far the timeline can be scrolled, in px

  /* ------------------------------------------------------------------ *
   * Filtering
   * ------------------------------------------------------------------ */
  function matches(p, skip) {
    if (state.era.size && skip !== 'era' && !state.era.has(p.eraKey)) return false;
    if (state.region.size && skip !== 'region' && !state.region.has(p.regionKey)) return false;
    if (state.category.size && skip !== 'category' && !state.category.has(p.categoryKey)) return false;
    if (state.status.size && skip !== 'status' && !state.status.has(p.statusKey)) return false;
    return !state.terms.length || state.terms.every((t) => p.hay.includes(t));
  }
  const facetField = { era: 'eraKey', region: 'regionKey', category: 'categoryKey', status: 'statusKey' };
  const activeCount = () => FACET_KEYS.reduce((n, k) => n + state[k].size, 0) + (state.q ? 1 : 0);

  /** Milestones that match the current filters. A search or the category and status
   *  filters narrow the list of people so far that the milestones step aside. */
  function eventsFor() {
    if (!state.milestones || state.terms.length || state.category.size || state.status.size) return [];
    return milestones.filter((m) => (!state.era.size || state.era.has(m.eraKey)) && (!state.region.size || !m.regionKey || state.region.has(m.regionKey)));
  }

  function applyFilter() {
    state.terms = fold(state.q).split(/\s+/).filter(Boolean);
    state.visible = people.filter((p) => matches(p));
    state.visibleEvents = state.visible.length ? eventsFor() : [];
    if (state.selected != null && !state.visible.some((p) => p.id === state.selected)) closeDetail({ restoreFocus: false });
    if (state.selectedEvent != null && !state.visibleEvents.some((m) => m.id === state.selectedEvent)) closeDetail({ restoreFocus: false });
    updateStatus();
    render();
    writeHash();
  }

  function updateStatus() {
    const n = state.visible.length, total = people.length;
    const filtered = activeCount() > 0;
    $('#count').replaceChildren(
      filtered ? 'Showing ' : 'Showing all ', el('b', null, String(n)), filtered ? ` of ${total}` : n === 1 ? ' person' : ' people',
    );
    $('#reset').hidden = !filtered;
    $('#ms-toggle').setAttribute('aria-pressed', String(state.milestones));
    searchInput.closest('.search').classList.toggle('has-value', !!state.q);

    const chips = [];
    if (state.q) chips.push(chip('Search', state.q, () => { state.q = ''; searchInput.value = ''; applyFilter(); }));
    for (const key of FACET_KEYS) {
      for (const v of state[key]) {
        const opt = FACETS[key].options.find((o) => o.value === v);
        chips.push(chip(FACETS[key].label, opt ? opt.label : v, () => { state[key].delete(v); syncMenus(); applyFilter(); }, opt && opt.era ? v : null));
      }
    }
    $('#chips').replaceChildren(...chips);

    // facet counts and badges
    for (const key of FACET_KEYS) {
      const menu = $(`#menu-${key}`);
      const field = facetField[key];
      const counts = new Map();
      for (const p of people) if (matches(p, key)) counts.set(p[field], (counts.get(p[field]) || 0) + 1);
      for (const input of $$('input', menu)) {
        const n = counts.get(input.value) || 0;
        input.closest('.opt').querySelector('.opt-n').textContent = n;
        input.closest('.opt').classList.toggle('is-zero', n === 0 && !input.checked);
      }
      const badge = $(`.filter[data-facet="${key}"] .badge`);
      badge.textContent = state[key].size;
      badge.hidden = state[key].size === 0;
      $(`.filter[data-facet="${key}"] .filter-btn`).classList.toggle('has-active', state[key].size > 0);
    }
    measureControls();
  }

  function chip(group, label, onRemove, era) {
    const remove = el('button', { type: 'button', 'aria-label': `Remove ${group} filter ${label}` }, '×');
    remove.addEventListener('click', onRemove);
    return el('span', { class: 'chip' },
      era ? el('i', { class: 'dot', 'data-era': era }) : null,
      el('span', null, `${group}: ${label}`),
      remove);
  }

  function resetFilters() {
    state.q = '';
    searchInput.value = '';
    for (const key of FACET_KEYS) state[key].clear();
    syncMenus();
    applyFilter();
  }

  /* ------------------------------------------------------------------ *
   * Filter menus
   * ------------------------------------------------------------------ */
  function buildMenus() {
    for (const key of FACET_KEYS) {
      const menu = $(`#menu-${key}`);
      menu.append(el('fieldset', null,
        el('legend', { class: 'sr-only' }, FACETS[key].label),
        FACETS[key].options.map((o) => el('label', { class: 'opt', 'data-era': o.era ? o.value : null },
          el('input', { type: 'checkbox', value: o.value }),
          o.era ? el('i', { class: 'dot' }) : null,
          el('span', { class: 'opt-label' }, o.label),
          el('span', { class: 'opt-n' }, '0')))));
    }
  }
  function syncMenus() {
    for (const key of FACET_KEYS) for (const input of $$(`#menu-${key} input`)) input.checked = state[key].has(input.value);
  }
  function closeMenus() {
    for (const f of $$('.filter')) { f.querySelector('.menu').hidden = true; f.querySelector('.filter-btn').setAttribute('aria-expanded', 'false'); }
  }

  /* ------------------------------------------------------------------ *
   * Timeline layout
   * ------------------------------------------------------------------ */
  /**
   * Places cards along the axis, one period at a time.
   *  - A period with few people is drawn on a linear scale, so distance is time.
   *  - A crowded period gives every person an equal slot instead; the axis then
   *    prints the year of each person rather than regular ticks.
   * A period is widened a little if its cards would otherwise be pushed off
   * their true position. Returns positions in px and the bands they sit in.
   */
  function layout(visible) {
    const lanes = new Array(LANES).fill(-Infinity);   // right edge of the last card in each lane
    const bands = [];
    const pos = new Map();
    let x0 = PAD_X;
    let prev = null;                                  // the last period that has anyone in it

    for (const pd of PERIODS) {
      const members = visible.filter((p) => p.period === pd.key);
      const slots = members.length > LINEAR_MAX;
      const band = { ...pd, x: x0, w: 0, tail: 0, span: 0, n: members.length, slots, years: members.map((p) => p.year), centuries: members.map((p) => p.centuryLabel), anchors: null };
      bands.push(band);
      if (!members.length) continue;

      const ideal = (members.length * (CARD_W + CARD_GAP)) / LANES;
      let w = slots ? ideal : Math.max(MIN_BAND_W, ideal * 1.1);
      // Start clear of the cards that end the previous period, so that all lanes are free again.
      const firstLeft = slots ? 0.5 * (w / members.length) : ((members[0].year - pd.from) / (pd.to - pd.from)) * w;
      const gap = Math.max(0, Math.max(...lanes) + CARD_GAP - (x0 + firstLeft - CARD_W / 2) + 1);
      if (gap > 0) { x0 += gap; band.x = x0; if (prev) prev.w += gap; }

      let packed = pack(members, x0, w, pd, lanes, slots);
      for (let attempt = 0, before = Infinity; !slots && packed.maxShift > SHIFT_OK && attempt < 14; attempt++) {
        if (packed.maxShift > before * 0.85) break;   // widening is not helping
        before = packed.maxShift;
        w *= 1.06;
        packed = pack(members, x0, w, pd, lanes, slots);
      }
      band.w = w;
      for (const item of packed.items) pos.set(item.p.id, item);
      for (let l = 0; l < LANES; l++) lanes[l] = packed.lanes[l];
      if (slots) {
        // Room for the years after the last birth in this period, when milestones fall there.
        const lastYear = band.years[band.n - 1];
        const later = state.visibleEvents.filter((ev) => ev.year > lastYear && ev.year < pd.to).length;
        if (later) band.tail = Math.round(Math.max((pd.to - lastYear) * TAIL_PPY, later * TAIL_PER_EVENT));
        // year -> position: the start of the period, the middle of each group of
        // people born in the same year, and the end of the period.
        const step = band.w / band.n, anchors = [{ year: pd.from, x: band.x }];
        for (let i = 0; i < band.n;) {
          let j = i;
          while (j < band.n && band.years[j] === band.years[i]) j++;
          anchors.push({ year: band.years[i], x: band.x + ((i + j) / 2) * step });
          i = j;
        }
        anchors.push({ year: pd.to, x: band.x + band.w + band.tail });
        band.anchors = anchors;
      }
      band.span = band.w + band.tail;
      x0 += band.span;
      prev = band;
    }

    // Never narrower than the viewport: stretch everything proportionally.
    const k = Math.max(1, (track.clientWidth || 0) / (x0 + PAD_X));
    if (k > 1) {
      x0 *= k;
      for (const b of bands) {
        b.x *= k; b.w *= k; b.tail *= k; b.span *= k;
        if (b.anchors) for (const a of b.anchors) a.x *= k;
      }
      for (const item of pos.values()) { item.x *= k; item.px *= k; }
    }
    // The canvas has to hold every card, including one pushed past the last period's end.
    let right = 0;
    for (const item of pos.values()) right = Math.max(right, item.px + CARD_W / 2);
    return { width: Math.max(x0 + PAD_X, right + 48), bands, pos };
  }

  function pack(members, x0, w, pd, lanes, slots) {
    const last = lanes.slice();
    const items = [];
    let maxShift = 0;
    members.forEach((p, i) => {
      const x = slots ? x0 + ((i + 0.5) * w) / members.length : x0 + ((p.year - pd.from) / (pd.to - pd.from)) * w;
      let lane = -1, best = Infinity;
      for (let l = 0; l < LANES; l++) {
        if (last[l] + CARD_GAP <= x - CARD_W / 2 + 0.5 && last[l] < best) { lane = l; best = last[l]; }
      }
      let px = x;
      if (lane < 0) {
        // Every lane is busy here: push the card right as little as possible.
        lane = 0;
        for (let l = 1; l < LANES; l++) if (last[l] < last[lane]) lane = l;
        px = Math.max(x, last[lane] + CARD_GAP + CARD_W / 2);
        maxShift = Math.max(maxShift, px - x);
      }
      last[lane] = px + CARD_W / 2;
      items.push({ p, x, px, lane });
    });
    return { items, lanes: last, maxShift };
  }

  /** The stretches a band is drawn as: the whole period, or one per century. */
  function regionsOf(b) {
    if (!b.slots) return [{ x: b.x, w: b.w, label: b.label, short: b.short }];
    const out = [], step = b.w / b.n;
    for (let i = 0; i < b.n;) {
      let j = i;
      while (j < b.n && b.centuries[j] === b.centuries[i]) j++;
      const n = j - i;
      out.push({ x: b.x + i * step, w: n * step, label: `${b.centuries[i]} · ${n} ${n === 1 ? 'person' : 'people'}`, short: b.centuries[i] });
      i = j;
    }
    if (b.tail > 0) out.push({ x: b.x + b.w, w: b.tail, label: `${b.years[b.n - 1] + 1} – ${PRESENT}`, short: 'today' });
    return out;
  }

  /** Where a year sits on the current axis (null when no period covers it). */
  function xAt(year) {
    if (!layoutNow) return null;
    const b = layoutNow.bands.find((b) => b.span > 0 && year >= b.from && year < b.to);
    if (!b) return null;
    if (!b.slots) return b.x + ((year - b.from) / (b.to - b.from)) * b.w;
    const a = b.anchors;
    if (year <= a[0].year) return a[0].x;
    for (let i = 1; i < a.length; i++) {
      if (year <= a[i].year) {
        const span = a[i].year - a[i - 1].year || 1;
        return a[i - 1].x + ((year - a[i - 1].year) / span) * (a[i].x - a[i - 1].x);
      }
    }
    return a[a.length - 1].x;
  }

  /** The year shown at a point on the axis (for the "Viewing" readout). */
  function yearAt(x) {
    const live = layoutNow.bands.filter((b) => b.span > 0);
    if (!live.length) return PRESENT;
    const b = live.find((b) => x < b.x + b.span) || live[live.length - 1];
    if (!b.slots) {
      const t = Math.min(1, Math.max(0, (x - b.x) / b.w));
      return b.from + t * (b.to - b.from);
    }
    const a = b.anchors;
    if (x <= a[0].x) return a[0].year;
    for (let i = 1; i < a.length; i++) {
      if (x <= a[i].x) {
        const span = a[i].x - a[i - 1].x || 1;
        return a[i - 1].year + ((x - a[i - 1].x) / span) * (a[i].year - a[i - 1].year);
      }
    }
    return a[a.length - 1].year;
  }

  /* ------------------------------------------------------------------ *
   * Timeline rendering
   * ------------------------------------------------------------------ */
  function buildCards() {
    const dots = el('div', { class: 'dots' });
    axisEl.append(el('div', { class: 'ticks' }), dots);
    const frag = document.createDocumentFragment();
    for (const p of people) {
      const avatar = el('span', { class: 'avatar' }, el('span', { 'aria-hidden': 'true' }, p.initials));
      const photo = photoOf(p);
      if (photo) {
        const img = el('img', { alt: '', loading: 'lazy', decoding: 'async', src: photo.src });
        img.addEventListener('error', () => img.remove());
        avatar.append(img);
      }
      const li = el('li', { class: 'person', 'data-id': p.id, 'data-era': p.eraKey },
        el('button', { class: 'card', type: 'button', 'aria-haspopup': 'dialog' },
          el('span', { class: 'card-era' }, p.eraShort),
          el('span', { class: 'card-place' }, p.place),
          el('span', { class: 'card-head' },
            avatar,
            el('span', { class: 'card-id' },
              el('span', { class: 'card-name' }, p.name),
              el('span', { class: 'card-years' }, p.lifespan || 'Birth year not recorded'))),
          el('span', { class: 'card-why' }, p.why)),
        el('span', { class: 'stem', 'aria-hidden': 'true' }));
      li.classList.toggle('is-approx', p.approx);
      li.addEventListener('pointerenter', () => setActive(p.id, true));
      li.addEventListener('pointerleave', () => setActive(p.id, false));
      cardEls.set(p.id, li);
      avatarEls.set(p.id, avatar);
      const dot = el('span', { class: 'axis-dot' + (p.approx ? ' is-approx' : ''), 'data-era': p.eraKey, 'data-id': p.id });
      dotEls.set(p.id, dot);
      dots.append(dot);
      frag.append(li);
    }
    cardsList.append(frag);
    canvas.append(evGuide);
  }

  function setActive(id, on) {
    cardEls.get(id)?.classList.toggle('is-active', on);
    dotEls.get(id)?.classList.toggle('is-active', on);
  }
  function setSelected(id, on) {
    cardEls.get(id)?.classList.toggle('is-selected', on);
    cardEls.get(id)?.querySelector('.card').setAttribute('aria-current', on ? 'true' : 'false');
    rowEls.get(id)?.classList.toggle('is-selected', on);
  }

  function render() {
    if (state.view === 'lifelines') { updatePin(); renderLifelines(); }
    else renderTimeline();
    measureControls();
  }

  function renderTimeline() {
    const visible = state.visible;
    emptyEl.hidden = visible.length > 0;
    if (isCompact()) { renderMobile(visible); updatePin(); return; }

    if (firstRender) canvas.classList.add('is-static');
    const wasIn = pinned() && inPin();   // was the reader inside the pinned section?
    const keep = track.scrollLeft;        // and where along the timeline?
    const L = layout(visible);
    layoutNow = L;
    canvas.style.width = `${L.width}px`;
    renderAxis(L);

    for (const p of people) {
      const li = cardEls.get(p.id), dot = dotEls.get(p.id), item = L.pos.get(p.id);
      li.hidden = dot.hidden = !item;
      if (!item) continue;
      li.dataset.side = item.lane % 2 === 0 ? 'above' : 'below';
      li.style.setProperty('--tier', item.lane >> 1);
      li.style.setProperty('--x', `${item.px}px`);
      li.style.setProperty('--dx', `${item.x - item.px}px`);
      dot.style.left = `${item.x}px`;
    }
    renderRail(L);
    renderMinimap(L);
    updatePin();
    if (wasIn) {
      track.scrollLeft = Math.min(keep, scrollLen);
      jumpTo(explorerTop() + track.scrollLeft);
    } else if (pinned() && window.scrollY > explorerTop()) {
      jumpTo(explorerTop());   // arrived from the compact list or from Lifelines
    }
    rememberScroll();
    updateMinimap();
    if (firstRender) requestAnimationFrame(() => requestAnimationFrame(() => canvas.classList.remove('is-static')));
  }

  function renderAxis(L) {
    const live = L.bands.filter((b) => b.w > 0);
    const bandFrag = document.createDocumentFragment();
    const labelFrag = document.createDocumentFragment();
    const tickFrag = document.createDocumentFragment();
    let tinted = true;   // alternate the background tint, region by region
    live.forEach((b, i) => {
      regionsOf(b).forEach((r, ri) => {
        const style = `left:${r.x}px;width:${r.w}px`;
        bandFrag.append(el('div', { class: 'band' + (tinted ? '' : ' is-plain'), style }));
        labelFrag.append(el('div', { class: 'band-region' + (tinted ? '' : ' is-plain'), style }, el('span', { class: 'band-label' }, r.label)));
        tinted = !tinted;
        if (ri > 0) tickFrag.append(el('span', { class: 'century-line', style: `left:${r.x}px` }));
      });
      tickFrag.append(el('div', { class: 'axis-line', style: `left:${b.x + 6}px;width:${Math.max(0, b.span - 12)}px` }));
      if (i > 0) tickFrag.append(el('span', { class: 'axis-break', style: `left:${b.x}px` }));

      // A tick under every person and the year under each group of them.
      const step = b.w / b.n;
      const xs = b.years.map((y, q) => (b.slots ? b.x + (q + 0.5) * step : b.x + ((y - b.from) / (b.to - b.from)) * b.w));
      let lastRight = -Infinity;
      for (let k = 0; k < b.n;) {
        let j = k;
        while (j < b.n && b.years[j] === b.years[k]) j++;
        for (let q = k; q < j; q++) tickFrag.append(el('span', { class: 'tick is-major', style: `left:${xs[q]}px` }));
        const cx = (xs[k] + xs[j - 1]) / 2, text = fmtYear(b.years[k]), half = text.length * 3.4 + 3;
        if (cx - half > lastRight) {
          tickFrag.append(el('span', { class: 'tick-label', style: `left:${cx}px` }, text));
          lastRight = cx + half;
        }
        k = j;
      }
    });
    bandsEl.replaceChildren(bandFrag);
    $('#band-labels').replaceChildren(labelFrag);
    axisEl.querySelector('.ticks').replaceChildren(tickFrag);
  }

  // Narrow screens: the same cards, stacked in birth order along a vertical rail.
  function renderMobile(visible) {
    canvas.style.width = '';
    const items = [];
    const shown = new Set(visible.map((p) => p.id));
    // People and milestones, in the order of the year they belong to.
    const entries = [
      ...visible.map((p) => ({ year: p.year, rank: 1, p })),
      ...state.visibleEvents.map((ev) => ({ year: ev.year, rank: 0, ev })),
    ].sort((a, b) => a.year - b.year || a.rank - b.rank || (a.p ? a.p.id : a.ev.id) - (b.p ? b.p.id : b.ev.id));
    let century = null;
    for (const entry of entries) {
      if (entry.ev) {
        const ev = entry.ev;
        items.push(el('li', { class: 'ms-item' },
          el('button', { class: 'ms-card', type: 'button', 'data-ev': ev.id, 'data-era': ev.eraKey, 'aria-haspopup': 'dialog' },
            el('b', null, `${ev.date || fmtYear(ev.year)} · ${ev.kind}`),
            el('strong', null, ev.title),
            el('span', null, ev.what))));
        continue;
      }
      const p = entry.p;
      if (p.centuryLabel !== century) {
        century = p.centuryLabel;
        items.push(el('li', { class: 'century', 'aria-hidden': 'true' }, century));
      }
      const li = cardEls.get(p.id);
      li.hidden = false;
      li.dataset.side = '';
      items.push(li);
    }
    for (const p of people) if (!shown.has(p.id)) cardEls.get(p.id).hidden = true;
    cardsList.replaceChildren(...items);
    syncEventSelection();
  }

  /* ------------------------------------------------------------------ *
   * The milestones rail above the timeline
   * ------------------------------------------------------------------ */
  function renderRail(L) {
    const items = [];
    for (const ev of state.visibleEvents) {
      const x = xAt(ev.year);
      if (x != null) items.push({ ev, x });
    }
    items.sort((a, b) => a.x - b.x);
    rail.hidden = !items.length;
    evGuide.style.display = 'none';
    if (!items.length) { rail.replaceChildren(); return; }
    rail.style.width = `${L.width}px`;
    rail.replaceChildren(...items.map(({ ev, x }) => {
      const btn = el('button', { class: 'ms', type: 'button', 'data-ev': ev.id, 'data-era': ev.eraKey, 'data-tip': `${ev.title} · ${ev.date || fmtYear(ev.year)}` },
        el('i', { class: 'dia', 'aria-hidden': 'true' }),
        el('span', { class: 't' }, el('b', null, fmtYear(ev.year)), ` ${ev.title}`));
      btn.style.left = `${x}px`;
      return btn;
    }));
    // Two rows of chips; an event that fits in neither stays a small diamond.
    const ends = [-Infinity, -Infinity];
    for (const btn of rail.children) {
      const x = parseFloat(btn.style.left);
      btn.classList.remove('is-dot');
      let w = btn.offsetWidth, row = -1;
      for (let r = 0; r < 2; r++) if (x - w / 2 >= ends[r] + 4) { row = r; break; }
      if (row < 0) {
        btn.classList.add('is-dot');
        w = 16;
        for (let r = 0; r < 2; r++) if (x - w / 2 >= ends[r] + 4) { row = r; break; }
        if (row < 0) row = ends[0] <= ends[1] ? 0 : 1;
      }
      ends[row] = Math.max(ends[row], x + w / 2);
      btn.style.top = row === 0 ? '2px' : '20px';
    }
    syncEventSelection();
  }

  /** Highlights whichever copy of a milestone is on screen (rail, flag, list item). */
  function syncEventSelection() {
    for (const el2 of $$('.ms, .ll-ev, .ms-card')) el2.classList.toggle('is-selected', Number(el2.dataset.ev) === state.selectedEvent);
  }

  /* ------------------------------------------------------------------ *
   * Minimap
   * ------------------------------------------------------------------ */
  function renderMinimap(L) {
    const W = mmSvg.clientWidth || 600, H = 36;
    mmScale = W / L.width;
    mmSvg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const frag = document.createDocumentFragment();
    for (const b of L.bands) {
      for (const r of regionsOf(b)) {
        if (!r.w) continue;
        frag.append(svg('rect', { class: 'mm-band', x: r.x * mmScale, y: 16, width: Math.max(1, r.w * mmScale - 1), height: 17, rx: 4 }));
        if (r.w * mmScale > r.short.length * 6 + 12) frag.append(svg('text', { class: 'mm-band-label', x: r.x * mmScale + 5, y: 11 }, r.short));
      }
    }
    for (const item of L.pos.values()) {
      frag.append(svg('circle', { class: 'mm-dot', 'data-era': item.p.eraKey, cx: item.px * mmScale, cy: 24.5 + (item.lane - 1.5) * 2.4, r: 1.7 }));
    }
    for (const ev of state.visibleEvents) {
      const x = xAt(ev.year);
      if (x != null) frag.append(svg('rect', { class: 'mm-ev', 'data-era': ev.eraKey, x: x * mmScale - 0.6, y: 14, width: 1.2, height: 21 }));
    }
    mmView = svg('rect', { class: 'mm-view', x: 0, y: 3, width: 12, height: H - 6, rx: 5 });
    frag.append(mmView);
    mmSvg.replaceChildren(frag);
  }

  let scrollTick = false;
  function updateMinimap() {
    if (!layoutNow || !mmView || isCompact()) return;
    if (scrollTick) return;
    scrollTick = true;
    requestAnimationFrame(() => {
      scrollTick = false;
      const left = track.scrollLeft, width = track.clientWidth;
      mmView.setAttribute('x', left * mmScale);
      mmView.setAttribute('width', Math.max(12, width * mmScale));
      mmRange.textContent = `${fmtYear(yearAt(left + 8))} – ${fmtYear(Math.min(PRESENT, yearAt(left + width - 8)))}`;
    });
  }

  /* ------------------------------------------------------------------ *
   * Lifelines
   * ------------------------------------------------------------------ */
  const llSegs = [];
  { let acc = 0; for (const pd of PERIODS) { llSegs.push({ pd, a: acc, b: acc + pd.ll }); acc += pd.ll; } }
  const llX = (year) => {
    const s = llSegs.find((s) => year < s.pd.to) || llSegs[llSegs.length - 1];
    return s.a + ((year - s.pd.from) / (s.pd.to - s.pd.from)) * (s.b - s.a);
  };
  const llYear = (x) => {
    const s = llSegs.find((s) => x < s.b) || llSegs[llSegs.length - 1];
    return s.pd.from + ((x - s.a) / (s.b - s.a)) * (s.pd.to - s.pd.from);
  };
  let llGuideLabel = null;   // year label that follows the pointer across the chart
  const clampYear = (y) => Math.min(PRESENT, Math.max(PERIODS[0].from, y));

  function renderLifelines() {
    const visible = state.visible;
    rowEls.clear();
    llBody.replaceChildren();
    if (!visible.length) {
      llBody.append(el('p', { class: 'll-empty' }, 'No one matches these filters.'));
      renderLlAxis();
      return;
    }

    const bands = el('div', { class: 'll-bands' }, llSegs.map((s) => el('div', { class: 'll-band', style: `left:${s.a * 100}%;width:${(s.b - s.a) * 100}%` })));
    const guide = el('div', { class: 'll-guide' });
    bands.append(guide);
    for (const ev of state.visibleEvents) {
      const line = el('span', { class: 'll-ev-line', 'data-ev': ev.id, 'data-era': ev.eraKey });
      line.style.left = `${llX(clampYear(ev.year)) * 100}%`;
      bands.append(line);
    }

    const frag = document.createDocumentFragment();
    // One section per era, in order of birth within it.
    for (const o of eraOptions) {
      const group = visible.filter((p) => p.eraKey === o.value);
      if (!group.length) continue;
      const n = group.length, born = group.filter((p) => !p.approx).map((p) => p.birth);
      frag.append(el('div', { class: 'll-run', 'data-era': o.value },
        el('i', { class: 'dot' }), el('b', null, o.label),
        el('span', null, born.length ? `${n} ${n === 1 ? 'person' : 'people'} · born ${fmtYear(Math.min(...born))} – ${fmtYear(Math.max(...born))}` : `${n} ${n === 1 ? 'person' : 'people'}`)));
      for (const p of group) {
        const cell = el('div', { class: 'll-cell' }, el('span', { class: 'll-bar' }));
        const row = el('div', { class: 'll-row', 'data-id': p.id, 'data-era': p.eraKey },
          el('button', { class: 'll-name', type: 'button', 'aria-haspopup': 'dialog' },
            el('i', { class: 'dot' }), el('span', null, p.name), el('small', null, p.approx ? '?' : String(p.birth))),
          cell);
        if (p.approx) {
          row.classList.add('is-approx');
          row.style.setProperty('--a', `${llX(p.year) * 100}%`);
        } else {
          const a = llX(p.birth), b = llX(p.end ?? p.birth);
          row.style.setProperty('--a', `${a * 100}%`);
          row.style.setProperty('--b', `${b * 100}%`);
          if (p.statusKey === 'living') row.classList.add('is-living');
          // A dot on the bar for every dated work inside the person's lifetime.
          const byYear = new Map();
          for (const wd of p.workDates || []) {
            if (wd.year < p.birth || wd.year > (p.end ?? PRESENT)) continue;
            if (!byYear.has(wd.year)) byYear.set(wd.year, []);
            byYear.get(wd.year).push(wd.work);
          }
          for (const [year, works] of byYear) {
            const mark = el('i', { class: 'll-work', 'aria-hidden': 'true' });
            mark.style.left = `${llX(year) * 100}%`;
            mark.dataset.tip = `${year} · ${works.join('; ')}`;
            cell.append(mark);
          }
        }
        if (p.id === state.selected) row.classList.add('is-selected');
        rowEls.set(p.id, row);
        frag.append(row);
      }
    }
    llBody.append(bands, frag);
    renderLlAxis();
    syncEventSelection();
  }

  function renderLlAxis() {
    const W = llAxis.clientWidth || 1000;
    const frag = document.createDocumentFragment();
    let lastRight = -Infinity;
    for (const s of llSegs) {
      const ppy = ((s.b - s.a) * W) / (s.pd.to - s.pd.from);
      if ((s.b - s.a) * W > 70) frag.append(el('span', { class: 'll-band-label', style: `left:${((s.a + s.b) / 2) * 100}%` }, s.pd.short));
      const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000].find((n) => n * ppy >= 40) || 2000;
      for (let y = Math.ceil((s.pd.from + 1) / step) * step; y <= s.pd.to - 1; y += step) {
        const left = `${llX(y) * 100}%`;
        frag.append(el('span', { class: 'll-tick is-major', style: `left:${left}` }));
        const text = y === 0 ? '1 CE' : fmtYear(y), x = llX(y) * W, half = text.length * 3.3 + 2;
        if (x - half > lastRight) {   // keep labels from running into each other on narrow screens
          frag.append(el('span', { class: 'll-tick-label', style: `left:${left}` }, text));
          lastRight = x + half;
        }
      }
    }
    const now = `${llX(PRESENT) * 100}%`;
    frag.append(el('span', { class: 'll-now', style: `left:${now}` }), el('span', { class: 'll-now-label', style: `left:${now}` }, 'now'));
    llScale.replaceChildren(frag);
    if (!llGuideLabel) llAxis.append((llGuideLabel = el('span', { class: 'll-guide-label' })));

    // Milestone flags: two staggered rows, with a line in the chart for each.
    const flags = document.createDocumentFragment();
    const ends = [-Infinity, -Infinity];
    for (const ev of state.visibleEvents) {
      const frac = llX(clampYear(ev.year)), x = frac * W;
      let row = -1;
      for (let r = 0; r < 2; r++) if (x - 5 >= ends[r] + 2) { row = r; break; }
      if (row < 0) row = ends[0] <= ends[1] ? 0 : 1;
      ends[row] = Math.max(ends[row], x + 5);
      const label = `${ev.title} · ${ev.date || fmtYear(ev.year)}`;
      const btn = el('button', { class: 'll-ev' + (row ? ' is-low' : ''), type: 'button', 'data-ev': ev.id, 'data-era': ev.eraKey, 'aria-label': label, 'data-tip': label },
        el('i', { 'aria-hidden': 'true' }));
      btn.style.left = `${frac * 100}%`;
      flags.append(btn);
    }
    llFlags.replaceChildren(flags);
    syncEventSelection();
  }

  /* ------------------------------------------------------------------ *
   * Detail panel
   * ------------------------------------------------------------------ */
  const wikiUrl = (p) => `https://en.wikipedia.org/wiki/${encodeURIComponent(p.source.replace(/ /g, '_'))}`;

  // The workbook's source summary is the first two sentences of the Wikipedia
  // article. A few were cut at an abbreviation ("fl. c."), so drop those.
  function cleanSummary(text) {
    const t = (text || '').trim();
    if (!/(?:[\s(;]c\.|fl\.)$/.test(t)) return t;
    const cut = t.replace(/\s*(?:fl\.\s*)?c\.$/, '');
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
    return end > 60 ? cut.slice(0, end + 1) : '';
  }
  function cleanNote(note) {
    const t = (note || '').replace(/;?\s*years? stored as negative numbers?/i, '').trim();
    return t && t.toLowerCase() !== 'living' ? t : '';
  }

  function contemporaries(p) {
    if (p.approx || p.end == null) return [];
    return people
      .filter((o) => o !== p && !o.approx && o.end != null)
      .map((o) => ({ o, overlap: Math.min(p.end, o.end) - Math.max(p.birth, o.birth) }))
      .filter((x) => x.overlap >= 0)
      .sort((a, b) => b.overlap - a.overlap || a.o.birth - b.o.birth)
      .map((x) => x.o);
  }

  function renderDetail(p) {
    detail.dataset.era = p.eraKey;
    const photo = photoOf(p);
    const portrait = el('div', { class: 'portrait' }, el('span', { 'aria-hidden': 'true' }, p.initials));
    const credit = el('figcaption', { class: 'credit', hidden: true });
    if (photo) {
      // With no portrait the initials stand alone and there is nothing to credit.
      const img = el('img', { alt: `Lead image from the Wikipedia article about ${p.name}`, src: photo.src });
      img.addEventListener('error', () => { img.remove(); credit.hidden = true; }, { once: true });
      portrait.append(img);
      credit.hidden = false;
      const text = creditText(photo);
      credit.replaceChildren(photo.page ? el('a', { href: photo.page, target: '_blank', rel: 'noopener' }, text) : text);
    }

    const sub = p.age != null ? ` · died aged ${p.age}`
      : p.approx ? ' · birth year not recorded'
      : p.statusKey === 'living' ? ' · living'
      : p.death == null ? ' · death date not recorded' : '';
    const fact = (term, value) => value && [el('dt', null, term), el('dd', null, value)];
    const note = cleanNote(p.note);
    const summary = cleanSummary(p.summary);
    const sameTime = contemporaries(p);

    detailBody.replaceChildren(
      el('figure', null, portrait, credit),
      el('p', { class: 'detail-era' }, el('i', { class: 'dot' }), p.era),
      el('h2', { id: 'detail-name', tabindex: '-1' }, p.name),
      el('p', { class: 'detail-dates' }, el('b', null, p.lifespan || 'Dates not recorded'), sub),
      el('ul', { class: 'tags' }, el('li', null, p.place), el('li', null, p.region), el('li', null, p.category)),
      el('p', { class: 'detail-why' }, p.why),
      el('dl', { class: 'facts' }, fact('Key works', p.works), fact('Primary focus', p.focus), fact('Dates', note)),
      summary && el('blockquote', { class: 'detail-summary' }, summary, el('cite', null, 'From Wikipedia')),
      el('a', { class: 'detail-link', href: wikiUrl(p), target: '_blank', rel: 'noopener' }, 'Read more on Wikipedia ↗'),
      sameTime.length ? renderContemporaries(sameTime) : null,
    );
    detailBody.scrollTop = 0;

    const i = state.visible.findIndex((o) => o.id === p.id);
    $('#detail-prev').disabled = i <= 0;
    $('#detail-next').disabled = i < 0 || i >= state.visible.length - 1;
  }

  function renderContemporaries(list) {
    const shown = state.contempAll ? list : list.slice(0, 8);
    const ul = el('ul', null, shown.map((o) => {
      const img = el('img', { alt: '', loading: 'lazy' });
      const photo = photoOf(o);
      if (photo) { img.src = photo.src; img.addEventListener('error', () => img.remove(), { once: true }); }
      return el('li', null, el('button', { type: 'button', 'data-select': o.id, 'data-era': o.eraKey },
        el('span', { class: 'mini' }, el('span', { 'aria-hidden': 'true' }, o.initials), img), el('span', null, o.name)));
    }));
    if (list.length > shown.length) {
      ul.append(el('li', null, el('button', { type: 'button', class: 'more', 'data-more': '' }, `+${list.length - shown.length} more`)));
    }
    return el('section', { class: 'contemp' }, el('h3', null, `Alive at the same time · ${list.length}`), ul);
  }

  function renderEvent(ev) {
    detail.dataset.era = ev.eraKey;
    const date = ev.date || fmtYear(ev.year);
    const wiki = ev.source ? `https://en.wikipedia.org/wiki/${encodeURIComponent(ev.source.replace(/ /g, '_'))}` : null;
    detailBody.replaceChildren(
      el('p', { class: 'detail-era' }, el('i', { class: 'dot' }), `Milestone · ${ev.kind || 'Event'}`),
      el('h2', { id: 'detail-name', tabindex: '-1' }, ev.title),
      el('p', { class: 'detail-dates' }, el('b', null, date)),
      el('ul', { class: 'tags' }, el('li', null, ev.region || 'Global'), el('li', null, ev.era)),
      el('p', { class: 'detail-why' }, ev.what),
      wiki && el('a', { class: 'detail-link', href: wiki, target: '_blank', rel: 'noopener' }, 'Read more on Wikipedia ↗'),
      el('p', { class: 'detail-source' }, 'Milestones come from the workbook’s Milestones sheet; the date was checked against the article named there.'),
    );
    detailBody.scrollTop = 0;
    $('#detail-prev').disabled = true;
    $('#detail-next').disabled = true;
  }

  let closeTimer = 0;
  function openDetail() {
    clearTimeout(closeTimer);
    detail.classList.remove('is-closing');
    detail.hidden = false;
  }
  function closeDetail({ restoreFocus = true } = {}) {
    if (detail.hidden || (state.selected == null && state.selectedEvent == null)) return;
    const personId = state.selected, eventId = state.selectedEvent;
    if (personId != null) setSelected(personId, false);
    state.selected = null;
    state.selectedEvent = null;
    syncEventSelection();
    detail.classList.add('is-closing');
    closeTimer = setTimeout(() => { detail.hidden = true; detail.classList.remove('is-closing'); }, mqReduce.matches ? 0 : 260);
    if (restoreFocus) {
      let target = null;
      if (personId != null) target = state.view === 'lifelines' ? rowEls.get(personId)?.querySelector('.ll-name') : cardEls.get(personId)?.querySelector('.card');
      else if (eventId != null) {
        target = state.view === 'lifelines'
          ? llFlags.querySelector(`.ll-ev[data-ev="${eventId}"]`)
          : rail.querySelector(`.ms[data-ev="${eventId}"]`) || cardsList.querySelector(`.ms-card[data-ev="${eventId}"]`);
      }
      target?.focus({ preventScroll: true });
    }
    writeHash();
  }

  function select(id, { focus = true } = {}) {
    const p = byId.get(id);
    if (!p) return;
    const wasOpen = !detail.hidden;
    if (state.selectedEvent != null) { state.selectedEvent = null; syncEventSelection(); }
    if (state.selected != null && state.selected !== id) setSelected(state.selected, false);
    state.selected = id;
    state.contempAll = false;
    setSelected(id, true);
    renderDetail(p);
    openDetail();
    if (state.view === 'lifelines') revealRow(p);
    else if (!isCompact()) revealCard(p, true);
    if (focus) $('#detail-name').focus({ preventScroll: true });
    if (wasOpen) announcer.textContent = `${p.name}, ${p.lifespan || 'dates not recorded'}`;
    writeHash();
  }

  function selectEvent(id, { focus = true } = {}) {
    const ev = milestoneById.get(id);
    if (!ev) return;
    const wasOpen = !detail.hidden;
    if (state.selected != null) setSelected(state.selected, false);
    state.selected = null;
    state.selectedEvent = id;
    renderEvent(ev);
    openDetail();
    syncEventSelection();
    if (focus) $('#detail-name').focus({ preventScroll: true });
    if (wasOpen) announcer.textContent = `${ev.title}, ${ev.date || fmtYear(ev.year)}`;
    writeHash();
  }

  /** A vertical guide through the timeline at the year of a milestone. */
  function showEventGuide(id, on) {
    const ev = milestoneById.get(id), x = ev && xAt(ev.year);
    if (on && x != null && !isCompact()) { evGuide.style.display = 'block'; evGuide.style.left = `${x}px`; }
    else evGuide.style.display = 'none';
  }
  /** In Lifelines: lights up the line of a milestone while its flag is hovered. */
  function highlightEventLine(id, on) {
    llBody.querySelector(`.ll-ev-line[data-ev="${id}"]`)?.classList.toggle('is-on', on);
  }

  function step(delta) {
    if (state.selected == null) return;
    const i = state.visible.findIndex((p) => p.id === state.selected);
    const next = state.visible[i + delta];
    if (next) select(next.id, { focus: false });
  }

  /** Scrolls the track so a person's card sits clear of the detail panel. */
  function revealCard(p, center) {
    const item = layoutNow?.pos.get(p.id);
    if (!item) return;
    const panel = detail.hidden ? 0 : detail.offsetWidth;
    const room = track.clientWidth - panel;
    const left = track.scrollLeft;
    let target = left;
    if (center) target = item.px - room / 2;
    else if (item.px - CARD_W / 2 < left + 24) target = item.px - CARD_W / 2 - 40;
    else if (item.px + CARD_W / 2 > left + room - 24) target = item.px + CARD_W / 2 - room + 40;
    if (target !== left) track.scrollTo({ left: Math.max(0, target), behavior: smooth() });
  }
  function revealRow(p) {
    const row = rowEls.get(p.id);
    if (!row) return;
    const top = row.getBoundingClientRect().top;
    const limit = controls.getBoundingClientRect().bottom + 80;
    const bottom = window.innerHeight - 40;
    if (top < limit || top > bottom) {
      window.scrollTo({ top: window.scrollY + top - (limit + bottom) / 2, behavior: smooth() });
    }
  }

  /* ------------------------------------------------------------------ *
   * Portraits (lead images from the Wikipedia articles the workbook cites)
   * ------------------------------------------------------------------ */
  // The portraits are stored with the site: scripts/fetch_portraits.py puts the
  // image files in assets/portraits/ and their credits in data/portraits.json,
  // which build.py inlines (src reads data/portraits.js). Nothing is fetched at
  // page load, so the timeline works offline.
  const photoById = new Map((window.PORTRAITS || []).map((r) => [r.id, r]));
  const photoOf = (p) => {
    const r = photoById.get(p.id);
    return r && r.src ? r : null;
  };
  const creditText = (rec) => `Image: ${rec.artist || 'Wikimedia Commons'}${rec.license ? ` · ${rec.license}` : ''}`;

  /* ------------------------------------------------------------------ *
   * URL state
   * ------------------------------------------------------------------ */
  function readHash() {
    const params = new URLSearchParams(location.hash.slice(1));
    state.q = params.get('q') || '';
    for (const key of FACET_KEYS) {
      const valid = new Set(FACETS[key].options.map((o) => o.value));
      state[key] = new Set((params.get(key) || '').split(',').filter((v) => valid.has(v)));
    }
    state.view = params.get('view') === 'lifelines' ? 'lifelines' : 'timeline';
    state.milestones = params.get('ms') !== '0';
    const id = Number(params.get('p'));
    state.selected = byId.has(id) ? id : null;
    const eventId = Number(params.get('e'));
    state.selectedEvent = milestoneById.has(eventId) ? eventId : null;
  }
  function writeHash() {
    const params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    for (const key of FACET_KEYS) if (state[key].size) params.set(key, [...state[key]].join(','));
    if (state.view !== 'timeline') params.set('view', state.view);
    if (!state.milestones) params.set('ms', '0');
    if (state.selected != null) params.set('p', state.selected);
    if (state.selectedEvent != null) params.set('e', state.selectedEvent);
    const hash = params.toString();
    try { history.replaceState(null, '', hash ? `#${hash}` : location.pathname + location.search); } catch (err) { /* file:// in some browsers */ }
  }

  /* ------------------------------------------------------------------ *
   * Chrome: stats, waves, theme
   * ------------------------------------------------------------------ */
  function buildMasthead() {
    const stats = [
      ['People', people.length],
      ['Eras', eraOptions.length],
      ['Regions', tally('regionKey').size],
      ['Living', people.filter((p) => p.statusKey === 'living').length],
    ];
    $('#stats').replaceChildren(...stats.map(([k, v]) => el('div', null, el('dt', null, k), el('dd', null, String(v)))));
    $('#foot-count').textContent = people.length;

    // Seven drifting waves, one per era.
    const W = 1440;
    eraOptions.forEach((o, i) => {
      const period = 520 + i * 46, amp = 15 + (i % 3) * 5, base = 34 + i * 30, phase = i * 1.3;
      let d = '';
      for (let x = 0; x <= W + period; x += 8) {
        const t = (x / period) * Math.PI * 2 + phase;
        const y = base + Math.sin(t) * amp + Math.sin(t * 3 + 1) * amp * 0.25;
        d += `${x ? 'L' : 'M'}${x} ${y.toFixed(1)}`;
      }
      const path = svg('path', { d, 'data-era': o.value });
      path.style.setProperty('--p', `${period}px`);
      path.style.setProperty('--t', `${36 + i * 8}s`);
      $('#waves').append(path);
    });

    $('#ll-legend').replaceChildren(...eraOptions.map((o) => el('span', { 'data-era': o.value }, el('i', { class: 'dot' }), ERAS[o.label]?.short || o.label)));
  }

  function syncThemeButton() {
    const dark = document.documentElement.dataset.theme === 'dark';
    $('#theme-toggle').setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
  }
  function syncPlaceholder() {
    searchInput.placeholder = isCompact() ? 'Search people…' : 'Search name, place, work…';
  }
  function setTheme(dark) {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    syncThemeButton();
    try { localStorage.setItem('feminists-theme', dark ? 'dark' : 'light'); } catch (err) { /* private mode */ }
  }

  /* ------------------------------------------------------------------ *
   * Pinning: in the timeline view the page's scroll drives the track
   * ------------------------------------------------------------------ */
  const pinned = () => explorer.classList.contains('is-pinned');
  const explorerTop = () => explorer.getBoundingClientRect().top + window.scrollY;
  const inPin = () => { const y = window.scrollY, top = explorerTop(); return y >= top - 2 && y <= top + scrollLen + pin.offsetHeight; };
  let lastPageY = 0, lastTrackX = 0, syncFrame = false;
  const rememberScroll = () => { lastPageY = window.scrollY; lastTrackX = track.scrollLeft; };

  /** Scrolls the page at once; the stylesheet's smooth scrolling must not apply here. */
  function jumpTo(y) {
    const root = document.documentElement;
    root.style.scrollBehavior = 'auto';
    window.scrollTo(0, y);
    root.style.scrollBehavior = '';
  }

  /** In the timeline view on a roomy screen, the section is made as tall as the timeline is long. */
  function updatePin() {
    const on = state.view === 'timeline' && !isCompact();
    explorer.classList.toggle('is-pinned', on);
    scrollLen = on && layoutNow ? Math.max(0, layoutNow.width - track.clientWidth) : 0;
    if (on) explorer.style.setProperty('--scroll-len', `${scrollLen}px`);
  }

  /** Keeps the page and the track together: whichever one moved last moves the other. */
  function scheduleSync() {
    if (syncFrame) return;
    syncFrame = true;
    requestAnimationFrame(() => {
      syncFrame = false;
      if (!pinned()) return;
      const y = window.scrollY, x = track.scrollLeft, top = explorerTop();
      if (y !== lastPageY) track.scrollLeft = Math.min(scrollLen, Math.max(0, y - top));
      else if (x !== lastTrackX) jumpTo(top + x);
      rememberScroll();
    });
  }

  /** Records the controls' height and, in the timeline view, sizes the card rows to the space left in the panel. */
  function measureControls() {
    explorer.style.setProperty('--controls-h', `${controls.offsetHeight}px`);
    if (isCompact() || state.view !== 'timeline') { explorer.classList.remove('no-why'); return; }
    const room = pin.clientHeight - controls.offsetHeight - $('#minimap').offsetHeight - rail.offsetHeight - 3 * STEM - AXIS_H;
    const lane = Math.round(Math.min(LANE_MAX, Math.max(LANE_MIN, room / LANES)));
    const card = lane - LANE_GAP;
    const lines = Math.max(0, Math.min(6, Math.floor((card - 88) / 17.25 + 0.03)));   // 88px is what the name and years need
    explorer.style.setProperty('--lane-h', `${lane}px`);
    explorer.style.setProperty('--card-h', `${card}px`);
    explorer.style.setProperty('--why-lines', String(lines));
    explorer.classList.toggle('no-why', lines === 0);
  }

  /* ------------------------------------------------------------------ *
   * Events
   * ------------------------------------------------------------------ */
  function bind() {
    // search
    let debounce = 0;
    searchInput.addEventListener('input', () => {
      state.q = searchInput.value.trim();
      clearTimeout(debounce);
      debounce = setTimeout(applyFilter, 140);
    });

    // filter menus
    $('#filters').addEventListener('click', (e) => {
      const btn = e.target.closest('.filter-btn');
      if (!btn) return;
      const open = btn.getAttribute('aria-expanded') === 'true';
      closeMenus();
      if (!open) { btn.setAttribute('aria-expanded', 'true'); btn.closest('.filter').querySelector('.menu').hidden = false; }
    });
    $('#filters').addEventListener('change', (e) => {
      const input = e.target.closest('input[type="checkbox"]');
      if (!input) return;
      const key = input.closest('.filter').dataset.facet;
      input.checked ? state[key].add(input.value) : state[key].delete(input.value);
      applyFilter();
    });
    document.addEventListener('click', (e) => { if (!e.target.closest('.filter')) closeMenus(); });
    $('#reset').addEventListener('click', resetFilters);
    emptyEl.addEventListener('click', (e) => { if (e.target.closest('[data-reset]')) resetFilters(); });

    // view and theme
    for (const b of $$('.seg button')) b.addEventListener('click', () => setView(b.dataset.view));
    $('#theme-toggle').addEventListener('click', () => setTheme(document.documentElement.dataset.theme !== 'dark'));

    // milestones: the toggle, the chips above the timeline, the flags in Lifelines, the cards in the compact list
    $('#ms-toggle').addEventListener('click', () => { state.milestones = !state.milestones; applyFilter(); });
    rail.addEventListener('click', (e) => { const b = e.target.closest('.ms'); if (b) selectEvent(Number(b.dataset.ev)); });
    rail.addEventListener('pointerover', (e) => { const b = e.target.closest('.ms'); if (b) showEventGuide(Number(b.dataset.ev), true); });
    rail.addEventListener('pointerout', (e) => { const b = e.target.closest('.ms'); if (b) showEventGuide(Number(b.dataset.ev), false); });
    rail.addEventListener('focusin', (e) => { const b = e.target.closest('.ms'); if (b) showEventGuide(Number(b.dataset.ev), true); });
    rail.addEventListener('focusout', (e) => { const b = e.target.closest('.ms'); if (b) showEventGuide(Number(b.dataset.ev), false); });
    llFlags.addEventListener('click', (e) => { const b = e.target.closest('.ll-ev'); if (b) selectEvent(Number(b.dataset.ev)); });
    llFlags.addEventListener('pointerover', (e) => { const b = e.target.closest('.ll-ev'); if (b) highlightEventLine(b.dataset.ev, true); });
    llFlags.addEventListener('pointerout', (e) => { const b = e.target.closest('.ll-ev'); if (b) highlightEventLine(b.dataset.ev, false); });
    cardsList.addEventListener('click', (e) => { const b = e.target.closest('.ms-card'); if (b) selectEvent(Number(b.dataset.ev)); });

    // a small tooltip for the dated works on the Lifelines bars and for the milestone chips
    const tip = el('div', { class: 'tip', role: 'tooltip', hidden: true });
    document.body.append(tip);
    const placeTip = (target) => {
      tip.textContent = target.dataset.tip;
      tip.hidden = false;
      const r = target.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
      let x = r.left + r.width / 2 - tw / 2, y = r.top - th - 8;
      if (y < 8) y = r.bottom + 8;
      tip.style.left = `${Math.max(8, Math.min(window.innerWidth - tw - 8, x))}px`;
      tip.style.top = `${y}px`;
    };
    let tipFor = null;
    const hideTip = () => { tip.hidden = true; tipFor = null; };
    document.addEventListener('pointerover', (e) => {
      const t = e.target.closest?.('[data-tip]');
      if (t) { tipFor = t; placeTip(t); }
    });
    document.addEventListener('pointerout', (e) => {
      const t = e.target.closest?.('[data-tip]');
      if (t && t === tipFor && !t.contains(e.relatedTarget)) hideTip();
    });
    document.addEventListener('focusin', (e) => { const t = e.target.closest?.('[data-tip]'); if (t) { tipFor = t; placeTip(t); } });
    document.addEventListener('focusout', () => hideTip());
    window.addEventListener('scroll', hideTip, { passive: true });

    // timeline: scrolling the page moves along it (see scheduleSync); dragging and the arrow keys move the track directly
    window.addEventListener('scroll', scheduleSync, { passive: true });

    let drag = null;
    track.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' || e.button !== 0) return;   // touch scrolls natively
      drag = { x: e.clientX, left: track.scrollLeft, moved: false, id: e.pointerId };
    });
    track.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) < 6) return;
      if (!drag.moved) { drag.moved = true; track.classList.add('is-dragging'); track.setPointerCapture(e.pointerId); }
      track.scrollLeft = drag.left - dx;
    });
    const endDrag = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (drag.moved) {
        // swallow the click that ends a drag
        const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
        track.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => track.removeEventListener('click', swallow, { capture: true }), 0);
      }
      track.classList.remove('is-dragging');
      drag = null;
    };
    track.addEventListener('pointerup', endDrag);
    track.addEventListener('pointercancel', endDrag);
    track.addEventListener('scroll', () => { updateMinimap(); scheduleSync(); }, { passive: true });

    track.addEventListener('keydown', (e) => {
      const dir = { ArrowRight: 1, ArrowLeft: -1, Home: 'home', End: 'end' }[e.key];
      if (!dir || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();   // otherwise the browser's own 40px step cancels the smooth scroll
      const list = state.visible, card = e.target.closest('.card');
      if (card) {
        // On a card: move to the previous or next person in the list.
        const i = list.findIndex((p) => cardEls.get(p.id) === card.parentElement);
        const target = dir === 'home' ? list[0] : dir === 'end' ? list[list.length - 1] : list[Math.min(list.length - 1, Math.max(0, i + dir))];
        cardEls.get(target.id).querySelector('.card').focus();
      } else if (dir === 'home') track.scrollTo({ left: 0, behavior: smooth() });
      else if (dir === 'end') track.scrollTo({ left: track.scrollWidth, behavior: smooth() });
      else track.scrollBy({ left: dir * track.clientWidth * 0.6, behavior: smooth() });
    });
    track.addEventListener('focusin', (e) => {
      const card = e.target.closest('.card');
      if (card && !drag) revealCard(byId.get(Number(card.parentElement.dataset.id)), false);
    });
    cardsList.addEventListener('click', (e) => {
      const card = e.target.closest('.card');
      if (card) select(Number(card.parentElement.dataset.id));
    });

    // minimap
    let mmDrag = false;
    const seek = (e) => {
      if (!layoutNow) return;
      const r = mmSvg.getBoundingClientRect();
      track.scrollLeft = ((e.clientX - r.left) / r.width) * layoutNow.width - track.clientWidth / 2;
    };
    mmSvg.addEventListener('pointerdown', (e) => { mmDrag = true; mmSvg.setPointerCapture(e.pointerId); seek(e); });
    mmSvg.addEventListener('pointermove', (e) => { if (mmDrag) seek(e); });
    mmSvg.addEventListener('pointerup', () => { mmDrag = false; });
    mmSvg.addEventListener('pointercancel', () => { mmDrag = false; });

    // lifelines
    llBody.addEventListener('click', (e) => {
      const row = e.target.closest('.ll-row');
      if (row) select(Number(row.dataset.id), { focus: false });
    });
    let guideFrame = false;
    llBody.addEventListener('pointermove', (e) => {
      if (guideFrame) return;
      guideFrame = true;
      requestAnimationFrame(() => {
        guideFrame = false;
        const guide = $('.ll-guide', llBody);
        if (!guide) return;
        const r = guide.parentElement.getBoundingClientRect();
        const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
        const year = Math.round(llYear(x));
        guide.style.left = `${x * 100}%`;
        guide.classList.add('is-on');
        llGuideLabel.style.left = `${x * 100}%`;
        llGuideLabel.textContent = fmtYear(year);
        llGuideLabel.classList.add('is-on');
        for (const p of state.visible) {
          const row = rowEls.get(p.id);
          if (row) row.classList.toggle('is-dim', !p.approx && (year < p.birth || year > (p.end ?? p.birth)));
        }
      });
    });
    llBody.addEventListener('pointerleave', () => {
      const guide = $('.ll-guide', llBody);
      if (guide) guide.classList.remove('is-on');
      llGuideLabel?.classList.remove('is-on');
      for (const row of rowEls.values()) row.classList.remove('is-dim');
    });

    // detail panel
    $('#detail-close').addEventListener('click', () => closeDetail());
    $('#detail-prev').addEventListener('click', () => step(-1));
    $('#detail-next').addEventListener('click', () => step(1));
    detailBody.addEventListener('click', (e) => {
      const more = e.target.closest('[data-more]');
      if (more) { state.contempAll = true; renderDetail(byId.get(state.selected)); return; }
      const btn = e.target.closest('[data-select]');
      if (btn) select(Number(btn.dataset.select));
    });

    // global keys
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!detail.hidden) closeDetail();
        else closeMenus();
        return;
      }
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
      if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey) { e.preventDefault(); searchInput.focus(); searchInput.select(); }
      if (!detail.hidden && detail.contains(e.target) && !typing) {
        if (e.key === 'ArrowLeft') { step(-1); e.preventDefault(); }
        if (e.key === 'ArrowRight') { step(1); e.preventDefault(); }
      }
    });

    // resize
    let resizeTimer = 0;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        measureControls();
        if (state.view === 'lifelines') renderLlAxis();
        else if (!isCompact()) renderTimeline();
      }, 120);
    });
    mqCompact.addEventListener('change', () => { firstRender = true; syncPlaceholder(); render(); });
    window.addEventListener('hashchange', () => {
      if (!/(?:^#|&)(q|era|region|category|status|view|p|e|ms)=/.test(location.hash)) return;   // a plain anchor, not a saved state
      readHash();
      searchInput.value = state.q;
      syncMenus();
      setView(state.view, false);
      applyFilter();
      if (state.selected != null && state.visible.some((p) => p.id === state.selected)) select(state.selected);
      else if (state.selectedEvent != null && state.visibleEvents.some((m) => m.id === state.selectedEvent)) selectEvent(state.selectedEvent);
    });

    // In-page links (the call to action, the skip link) scroll without touching the URL, which holds the filter state.
    document.addEventListener('click', (e) => {
      const link = e.target.closest('a[href^="#"]');
      const target = link && $(link.getAttribute('href'));
      if (!target) return;
      e.preventDefault();
      target.scrollIntoView({ block: 'start', behavior: smooth() });
      if (link.classList.contains('skip-link')) track.focus({ preventScroll: true });
    });
  }

  function setView(view, write = true) {
    const was = pinned(), keep = track.scrollLeft;
    state.view = view;
    for (const b of $$('.seg button')) b.setAttribute('aria-pressed', String(b.dataset.view === view));
    viewTimeline.hidden = view !== 'timeline';
    viewLifelines.hidden = view !== 'lifelines';
    render();
    if (was && !pinned()) jumpTo(explorerTop());   // Lifelines start at their top
    else if (!was && pinned() && window.scrollY >= explorerTop() - 2) {
      track.scrollLeft = Math.min(keep, scrollLen);   // back to where the timeline was left
      jumpTo(explorerTop() + track.scrollLeft);
      rememberScroll();
    }
    if (write) writeHash();
  }

  /* ------------------------------------------------------------------ *
   * Start
   * ------------------------------------------------------------------ */
  function init() {
    if (!people.length) {
      $('#explorer').replaceChildren(el('p', { class: 'noscript' }, 'The data file did not load. Run scripts/xlsx_to_json.py to regenerate data/feminists.js.'));
      return;
    }
    syncThemeButton();
    syncPlaceholder();
    buildMasthead();
    buildMenus();
    buildCards();
    bind();
    readHash();
    searchInput.value = state.q;
    syncMenus();
    state.terms = fold(state.q).split(/\s+/).filter(Boolean);
    state.visible = people.filter((p) => matches(p));
    state.visibleEvents = state.visible.length ? eventsFor() : [];
    updateStatus();
    setView(state.view, false);
    writeHash();
    if (state.selected != null && state.visible.some((p) => p.id === state.selected)) select(state.selected, { focus: false });
    else if (state.selectedEvent != null && state.visibleEvents.some((m) => m.id === state.selectedEvent)) selectEvent(state.selectedEvent, { focus: false });
    else { state.selected = null; state.selectedEvent = null; }
    firstRender = false;
    // the width of a chip depends on the web font: lay the rail out again once the fonts have arrived
    document.fonts?.ready.then(() => { if (state.view === 'timeline' && layoutNow && !isCompact()) renderRail(layoutNow); });
  }

  init();
})();

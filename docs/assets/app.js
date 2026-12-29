// Awesome Physical Harness — review UI. No build step, no dependencies.
// Everything that comes from the data files is inserted with textContent, never innerHTML.

const SVG_NS = 'http://www.w3.org/2000/svg';
const $ = (sel, root = document) => root.querySelector(sel);

function setAttrs(el, attrs) {
  if (!attrs) return;
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.setAttribute('class', v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
}
function append(el, kids) {
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
const h = (tag, attrs, ...kids) => { const el = document.createElement(tag); setAttrs(el, attrs); return append(el, kids); };
const s = (tag, attrs, ...kids) => { const el = document.createElementNS(SVG_NS, tag); setAttrs(el, attrs); return append(el, kids); };
const safeUrl = (u) => (typeof u === 'string' && /^https?:\/\//i.test(u.trim()) ? u.trim() : null);
const arr = (v) => (Array.isArray(v) ? v.filter((x) => x != null && x !== '') : v == null || v === '' ? [] : [v]);

// ---------------------------------------------------------------- data

let TAX = null;
let AXES = [];
let ENTRIES = [];
const BY_ID = new Map();

const REVIEW_LABEL = { keep: 'Keep', unsure: 'Unsure', drop: 'Drop' };

const reviews = {
  key: 'aph-review-v1',
  data: {},
  load() {
    try { this.data = JSON.parse(localStorage.getItem(this.key) || '{}') || {}; } catch { this.data = {}; }
  },
  save() { try { localStorage.setItem(this.key, JSON.stringify(this.data)); } catch { /* private mode */ } },
  get(id) { return this.data[id] || null; },
  set(id, patch) {
    const cur = { ...(this.data[id] || {}), ...patch, t: new Date().toISOString() };
    if (!cur.s && !cur.n) delete this.data[id]; else this.data[id] = cur;
    this.save();
  },
  count() { return Object.values(this.data).filter((r) => r && r.s).length; },
};

function slugify(str) {
  return String(str || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'entry';
}

function normalise(raw) {
  const seen = new Set();
  return raw.map((e) => {
    const out = { ...e };
    let id = e.id || slugify(e.name || e.title);
    while (seen.has(id)) id += '-x';
    seen.add(id);
    out.id = id;
    for (const k of ['org', 'models', 'benchmarks']) out[k] = arr(e[k]);
    for (const ax of TAX.axes) out[ax.id] = arr(e[ax.id]);
    out.links = e.links && typeof e.links === 'object' ? e.links : {};
    const m = /^(\d{4})(?:-(\d{1,2}))?/.exec(String(e.date || ''));
    out._year = m ? Number(m[1]) : null;
    out._month = m && m[2] ? Number(m[2]) : null;
    out._q = out._month ? Math.ceil(out._month / 3) : null;
    out._date = m ? `${m[1]}-${String(out._month || 1).padStart(2, '0')}` : '';
    out.year = out._year ? [String(out._year)] : [];
    out._hasCode = !!safeUrl(out.links.code);
    return out;
  });
}

const vals = (e, axisId) => e[axisId] || [];

function buildAxes() {
  AXES = TAX.axes.map((ax) => ({ ...ax, values: ax.values.map((v) => ({ ...v })) }));
  // Values that appear in the data but not in the taxonomy are still shown, after the defined ones.
  for (const ax of AXES) {
    const known = new Set(ax.values.map((v) => v.id));
    const extra = new Set();
    for (const e of ENTRIES) for (const v of vals(e, ax.id)) if (!known.has(v)) extra.add(v);
    for (const v of [...extra].sort()) ax.values.push({ id: v, label: v.replace(/^other:/, ''), extra: true });
  }
  const years = [...new Set(ENTRIES.map((e) => e._year).filter(Boolean))].sort((a, b) => b - a);
  AXES.push({ id: 'year', label: 'Year', question: 'When was it first released?', multi: false, open: false, values: years.map((y) => ({ id: String(y), label: String(y) })) });
  for (const ax of AXES) ax.map = new Map(ax.values.map((v) => [v.id, v]));
}
const axisOf = (id) => AXES.find((a) => a.id === id);
const labelOf = (axisId, v) => axisOf(axisId)?.map.get(v)?.label ?? v;
const slotOf = (v) => axisOf('paradigm')?.map.get(v)?.slot || 0;
const isMuted = (axisId, v) => !!axisOf(axisId)?.map.get(v)?.muted;
// Values worth showing as a chip on a card: defined, not "n/a"/"unknown", and not the empty default.
const shown = (e, axisId) => vals(e, axisId).filter((v) => !isMuted(axisId, v) && v !== 'none');

function searchText(e) {
  const parts = [e.name, e.title, e.authors, e.venue, e.arxiv, e.summary, e.harness, e.results, e.notes, ...e.org, ...e.models, ...e.benchmarks];
  for (const ax of AXES) for (const v of vals(e, ax.id)) { if (!ax.map.get(v)?.muted) parts.push(v, labelOf(ax.id, v), ax.map.get(v)?.long); }
  return parts.filter(Boolean).join(' \n ').toLowerCase();
}

// ---------------------------------------------------------------- state

const state = {
  view: 'browse',
  q: '',
  sort: 'date',
  layout: 'cards',
  filters: {},      // axisId -> Set of value ids
  modes: {},        // axisId -> 'all' when every selected value must match
  code: false,
  verified: false,
  core: false,
  review: '',       // '', todo, keep, unsure, drop, noted
  entry: null,
  mr: 'paradigm',
  mc: 'hierarchy',
  mu: false,        // matrix: also show "not applicable" and "unknown"
  tq: null,
};
const VIEWS = ['browse', 'matrix', 'timeline', 'taxonomy'];
const SORTS = { date: 'Newest first', old: 'Oldest first', name: 'Name', relevance: 'Most central first' };

function readHash() {
  const p = new URLSearchParams(location.hash.replace(/^#/, ''));
  state.view = VIEWS.includes(p.get('v')) ? p.get('v') : 'browse';
  state.q = p.get('q') || '';
  state.sort = SORTS[p.get('sort')] ? p.get('sort') : 'date';
  state.layout = p.get('layout') === 'table' ? 'table' : 'cards';
  state.filters = {};
  state.modes = {};
  for (const [k, v] of p) {
    if (k.startsWith('f.') && v) state.filters[k.slice(2)] = new Set(v.split(',').filter(Boolean));
    if (k.startsWith('m.') && v === 'all') state.modes[k.slice(2)] = 'all';
  }
  state.code = p.get('code') === '1';
  state.verified = p.get('verified') === '1';
  state.core = p.get('core') === '1';
  state.review = ['todo', 'keep', 'unsure', 'drop', 'noted'].includes(p.get('rv')) ? p.get('rv') : '';
  state.entry = p.get('e') || null;
  state.mr = p.get('mr') || 'paradigm';
  state.mc = p.get('mc') || 'hierarchy';
  state.mu = p.get('mu') === '1';
  state.tq = p.get('tq') || null;
}

function hashString() {
  const p = new URLSearchParams();
  if (state.view !== 'browse') p.set('v', state.view);
  if (state.q) p.set('q', state.q);
  if (state.sort !== 'date') p.set('sort', state.sort);
  if (state.layout !== 'cards') p.set('layout', state.layout);
  for (const [k, set] of Object.entries(state.filters)) if (set.size) p.set(`f.${k}`, [...set].join(','));
  for (const [k, m] of Object.entries(state.modes)) if (m === 'all' && state.filters[k]?.size > 1) p.set(`m.${k}`, 'all');
  if (state.code) p.set('code', '1');
  if (state.verified) p.set('verified', '1');
  if (state.core) p.set('core', '1');
  if (state.review) p.set('rv', state.review);
  if (state.view === 'matrix') { p.set('mr', state.mr); p.set('mc', state.mc); if (state.mu) p.set('mu', '1'); }
  if (state.view === 'timeline' && state.tq) p.set('tq', state.tq);
  if (state.entry) p.set('e', state.entry);
  const str = p.toString();
  return str ? `#${str}` : '';
}

function commit({ push = false } = {}) {
  const target = hashString() || location.pathname + location.search;
  if ((location.hash || '') !== hashString()) {
    if (push) history.pushState(null, '', target); else history.replaceState(null, '', target);
  }
  render();
}

// ---------------------------------------------------------------- filtering

function matches(e, skipAxis) {
  if (state.q) {
    for (const tok of state.q.toLowerCase().split(/\s+/).filter(Boolean)) if (!e._text.includes(tok)) return false;
  }
  for (const ax of AXES) {
    if (ax.id === skipAxis) continue;
    const sel = state.filters[ax.id];
    if (!sel || !sel.size) continue;
    const v = vals(e, ax.id);
    if (state.modes[ax.id] === 'all') { for (const x of sel) if (!v.includes(x)) return false; }
    else if (!v.some((x) => sel.has(x))) return false;
  }
  if (state.code && !e._hasCode) return false;
  if (state.verified && !e.verified) return false;
  if (state.core && Number(e.relevance) !== 3) return false;
  if (state.review) {
    const r = reviews.get(e.id);
    if (state.review === 'todo' && r && r.s) return false;
    if (state.review === 'noted' && !(r && r.n)) return false;
    if (['keep', 'unsure', 'drop'].includes(state.review) && !(r && r.s === state.review)) return false;
  }
  return true;
}

function sortEntries(list) {
  const byName = (a, b) => String(a.name).localeCompare(String(b.name), undefined, { sensitivity: 'base' });
  const byDate = (a, b) => (b._date || '').localeCompare(a._date || '') || byName(a, b);
  const out = [...list];
  if (state.sort === 'name') out.sort(byName);
  else if (state.sort === 'old') out.sort((a, b) => (a._date || '9999').localeCompare(b._date || '9999') || byName(a, b));
  else if (state.sort === 'relevance') out.sort((a, b) => (Number(b.relevance) || 0) - (Number(a.relevance) || 0) || byDate(a, b));
  else out.sort(byDate);
  return out;
}

let CURRENT = [];
const hasFilters = () => !!(state.q || state.code || state.verified || state.core || state.review || Object.values(state.filters).some((x) => x.size));

function clearFilters() {
  state.q = ''; state.filters = {}; state.modes = {};
  state.code = state.verified = state.core = false; state.review = '';
  if (ui.search) ui.search.value = '';
}
function toggleFilter(axisId, v, on) {
  const set = state.filters[axisId] || (state.filters[axisId] = new Set());
  const want = on == null ? !set.has(v) : on;
  if (want) set.add(v); else set.delete(v);
}

// ---------------------------------------------------------------- shared pieces

const ui = { mounted: null };
const openFacets = new Map();

function kwChip(v, { button = false, onclick } = {}) {
  const def = axisOf('paradigm').map.get(v);
  const kids = [h('span', { class: `dot s${slotOf(v)}`, 'aria-hidden': 'true' }), def?.label || v];
  return button
    ? h('button', { type: 'button', class: 'chip kw', title: def?.long ? `${def.long}: filter by this keyword` : 'Filter by this keyword', onclick }, kids)
    : h('span', { class: 'chip kw', title: def?.long }, kids);
}
function tagChip(axisId, v, { button = false, onclick } = {}) {
  if (axisId === 'paradigm') return kwChip(v, { button, onclick });
  const label = labelOf(axisId, v);
  const desc = axisOf(axisId)?.map.get(v)?.desc;
  return button
    ? h('button', { type: 'button', class: `chip${isMuted(axisId, v) ? ' soft' : ''}`, title: `${axisOf(axisId).label}: ${label}${desc ? ` — ${desc}` : ''}`, onclick }, label)
    : h('span', { class: 'chip soft', title: `${axisOf(axisId).label}${desc ? `: ${desc}` : ''}` }, label);
}
function reviewMark(id) {
  const r = reviews.get(id);
  if (!r || !r.s) return r && r.n ? h('span', { class: 'mark', title: 'You left a note' }, 'Note') : null;
  return h('span', { class: `mark ${r.s}`, title: r.n ? `Your review: ${REVIEW_LABEL[r.s]} — ${r.n}` : `Your review: ${REVIEW_LABEL[r.s]}` }, REVIEW_LABEL[r.s]);
}
function linkList(e, cls) {
  const names = { paper: 'Paper', project: 'Project', code: 'Code', blog: 'Blog', video: 'Video', docs: 'Docs', leaderboard: 'Leaderboard' };
  const out = [];
  for (const [k, u] of Object.entries(e.links)) {
    const url = safeUrl(u);
    if (!url) continue;
    out.push(h('a', { class: cls, href: url, target: '_blank', rel: 'noopener', onclick: (ev) => ev.stopPropagation() }, names[k] || k.charAt(0).toUpperCase() + k.slice(1)));
  }
  return out;
}

function filterSummary(total) {
  const line = h('div', { class: 'summary-line' });
  line.append(h('span', null, h('strong', null, String(CURRENT.length)), ` of ${total} entries`));
  const pill = (k, label, remove) => h('span', { class: 'pill' }, h('span', { class: 'k' }, k), label,
    h('button', { type: 'button', 'aria-label': `Remove filter ${k} ${label}`, onclick: () => { remove(); commit(); } }, '×'));
  if (state.q) line.append(pill('Search', state.q, () => { state.q = ''; if (ui.search) ui.search.value = ''; }));
  for (const ax of AXES) {
    const set = state.filters[ax.id];
    if (!set || !set.size) continue;
    const joiner = state.modes[ax.id] === 'all' ? ' + ' : ' or ';
    line.append(pill(ax.label, [...set].map((v) => labelOf(ax.id, v)).join(joiner), () => { delete state.filters[ax.id]; delete state.modes[ax.id]; }));
  }
  if (state.code) line.append(pill('Has', 'public code', () => { state.code = false; }));
  if (state.verified) line.append(pill('Only', 'source-checked', () => { state.verified = false; }));
  if (state.core) line.append(pill('Only', 'core entries', () => { state.core = false; }));
  if (state.review) line.append(pill('My review', { todo: 'not reviewed', keep: 'keep', unsure: 'unsure', drop: 'drop', noted: 'has a note' }[state.review], () => { state.review = ''; }));
  if (hasFilters()) line.append(h('button', { type: 'button', class: 'link-btn', onclick: () => { clearFilters(); commit(); } }, 'Clear all'));
  return line;
}

// tooltip ------------------------------------------------------------
const tip = {
  el: null,
  show(content, x, y) {
    this.el.replaceChildren(...[content].flat().filter((n) => n != null && n !== false));
    this.el.hidden = false;
    const r = this.el.getBoundingClientRect();
    let left = x + 14; let top = y + 14;
    if (left + r.width > innerWidth - 8) left = Math.max(8, x - r.width - 14);
    if (top + r.height > innerHeight - 8) top = Math.max(8, y - r.height - 14);
    this.el.style.left = `${left}px`; this.el.style.top = `${top}px`;
  },
  hide() { if (this.el) this.el.hidden = true; },
};
function bindTip(node, build) {
  node.addEventListener('pointermove', (ev) => tip.show(build(), ev.clientX, ev.clientY));
  node.addEventListener('pointerleave', () => tip.hide());
  node.addEventListener('focus', () => { const r = node.getBoundingClientRect(); tip.show(build(), r.left + r.width / 2, r.top + Math.min(r.height, 40)); });
  node.addEventListener('blur', () => tip.hide());
}

// ---------------------------------------------------------------- facets

function renderFacets() {
  const root = $('#facets');
  const scroll = root.scrollTop;
  const focusKey = document.activeElement?.dataset?.key;
  root.querySelectorAll('details.facet').forEach((d) => openFacets.set(d.dataset.axis, d.open));

  const head = h('div', { class: 'facet-head' },
    h('h2', null, 'Filters'),
    h('button', { type: 'button', class: 'link-btn', disabled: !hasFilters(), onclick: () => { clearFilters(); commit(); } }, 'Clear all'));
  const blocks = [head];

  for (const ax of AXES) {
    const sel = state.filters[ax.id] || new Set();
    const counts = new Map();
    for (const e of ENTRIES) if (matches(e, ax.id)) for (const v of vals(e, ax.id)) counts.set(v, (counts.get(v) || 0) + 1);
    const isOpen = openFacets.has(ax.id) ? openFacets.get(ax.id) : !!ax.open || sel.size > 0;
    const det = h('details', { class: 'facet', open: isOpen, dataset: { axis: ax.id } });
    det.append(h('summary', null, ax.label, sel.size ? h('span', { class: 'sel-count' }, String(sel.size)) : null));
    if (ax.question) det.append(h('p', { class: 'question' }, ax.question));
    if (ax.multi && sel.size > 1) {
      const mode = state.modes[ax.id] === 'all' ? 'all' : 'any';
      det.append(h('div', { class: 'mode' }, 'Match',
        h('span', { class: 'seg' },
          h('button', { type: 'button', 'aria-pressed': String(mode === 'any'), onclick: () => { delete state.modes[ax.id]; commit(); } }, 'any'),
          h('button', { type: 'button', 'aria-pressed': String(mode === 'all'), onclick: () => { state.modes[ax.id] = 'all'; commit(); } }, 'all'))));
    }
    const list = h('ul', { class: 'opts' });
    for (const v of ax.values) {
      const n = counts.get(v.id) || 0;
      const checked = sel.has(v.id);
      if (!n && !checked && v.extra) continue;
      const key = `${ax.id}:${v.id}`;
      const box = h('input', { type: 'checkbox', checked, dataset: { key }, onchange: (ev) => { toggleFilter(ax.id, v.id, ev.target.checked); commit(); } });
      list.append(h('li', null, h('label', { class: `opt${n ? '' : ' zero'}`, title: [v.long, v.desc].filter(Boolean).join(': ') || null },
        box,
        ax.id === 'paradigm' ? h('span', { class: `dot s${v.slot || 0}`, 'aria-hidden': 'true' }) : null,
        h('span', { class: 'lbl' }, v.label),
        h('span', { class: 'n' }, String(n)))));
    }
    det.append(list);
    blocks.push(det);
  }

  const flag = (key, label, title) => h('li', null, h('label', { class: 'opt', title },
    h('input', { type: 'checkbox', checked: state[key], dataset: { key: `flag:${key}` }, onchange: (ev) => { state[key] = ev.target.checked; commit(); } }),
    h('span', { class: 'lbl' }, label),
    h('span', { class: 'n' }, String(ENTRIES.filter((e) => (key === 'code' ? e._hasCode : key === 'verified' ? e.verified : Number(e.relevance) === 3)).length))));
  const more = h('details', { class: 'facet', open: openFacets.has('_more') ? openFacets.get('_more') : true, dataset: { axis: '_more' } },
    h('summary', null, 'More'),
    h('ul', { class: 'opts' },
      flag('code', 'Has public code', 'Only entries with a public repository'),
      flag('core', 'Core entries only', 'Only entries judged central to the topic (relevance 3)'),
      flag('verified', 'Source-checked only', 'Only entries whose title, date and claims were checked against a primary page')));
  blocks.push(more);

  root.replaceChildren(...blocks);
  root.scrollTop = scroll;
  if (focusKey) root.querySelector(`[data-key="${CSS.escape(focusKey)}"]`)?.focus();
}

// ---------------------------------------------------------------- browse

function mountBrowse(main) {
  ui.search = h('input', { class: 'search', type: 'search', placeholder: 'Search names, titles, models, benchmarks…', 'aria-label': 'Search entries', value: state.q,
    oninput: (ev) => { state.q = ev.target.value.trim(); commit(); } });
  ui.sort = h('select', { class: 'ctl', 'aria-label': 'Sort order', onchange: (ev) => { state.sort = ev.target.value; commit(); } },
    Object.entries(SORTS).map(([k, label]) => h('option', { value: k }, label)));
  ui.layoutSeg = h('span', { class: 'seg', role: 'group', 'aria-label': 'Layout' },
    h('button', { type: 'button', dataset: { layout: 'cards' }, onclick: () => { state.layout = 'cards'; commit(); } }, 'Cards'),
    h('button', { type: 'button', dataset: { layout: 'table' }, onclick: () => { state.layout = 'table'; commit(); } }, 'Table'));
  ui.review = h('select', { class: 'ctl', 'aria-label': 'Filter by my review', onchange: (ev) => { state.review = ev.target.value; commit(); } },
    [['', 'My review: all'], ['todo', 'Not reviewed yet'], ['keep', 'Marked keep'], ['unsure', 'Marked unsure'], ['drop', 'Marked drop'], ['noted', 'Has a note']]
      .map(([k, label]) => h('option', { value: k }, label)));
  const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: importReviews });
  ui.reviewCount = h('span', { class: 'unverified' });
  const toolbar = h('div', { class: 'toolbar' },
    h('button', { type: 'button', class: 'ghost only-mobile', onclick: () => toggleFacetPanel(true) }, 'Filters'),
    ui.search, ui.sort, ui.layoutSeg,
    h('span', { class: 'spacer' }),
    ui.review, ui.reviewCount,
    h('button', { type: 'button', class: 'ghost', title: 'Download your review marks and notes as JSON', onclick: exportReviews }, 'Export review'),
    h('button', { type: 'button', class: 'ghost', title: 'Load review marks from a JSON file exported here', onclick: () => file.click() }, 'Import'),
    file);
  ui.summary = h('div');
  ui.results = h('div');
  main.replaceChildren(toolbar, ui.summary, ui.results);
}

const CARD_AXES = ['form', 'hierarchy', 'coupling', 'improvement_depth'];

function card(e) {
  const open = () => { state.entry = e.id; commit({ push: true }); };
  const el = h('article', { class: `card${state.entry === e.id ? ' is-open' : ''}`, onclick: open });
  // append() here is the null-skipping helper, not Element.append (which would print "null").
  append(el, [
    h('div', { class: 'card-top' },
      h('h3', null, h('button', { type: 'button', class: 'link-btn', style: { color: 'inherit', font: 'inherit' }, onclick: (ev) => { ev.stopPropagation(); open(); } }, e.name || e.title)),
      h('span', { class: 'when' }, [e._date, e.venue && e.venue !== 'arXiv' ? e.venue : null].filter(Boolean).join(' · '))),
    e.title && e.title !== e.name ? h('p', { class: 'title' }, e.title) : null,
    e.summary ? h('p', { class: 'sum' }, e.summary) : null,
    h('div', { class: 'chips' },
      e.paradigm.map((v) => kwChip(v)),
      CARD_AXES.map((axisId) => shown(e, axisId).map((v) => tagChip(axisId, v)))),
    h('div', { class: 'card-foot' },
      h('span', { class: 'links' }, linkList(e)),
      h('span', { class: 'right' },
        reviewMark(e.id),
        e.verified ? null : h('span', { class: 'unverified', title: 'Not yet checked against a primary source' }, 'unchecked'),
        e.kind.map((k) => h('span', { class: 'badge' }, labelOf('kind', k)))))]);
  return el;
}

function listTable(list) {
  const sortBtn = (label, key, alt) => h('button', { type: 'button', class: 'sort', onclick: () => { state.sort = state.sort === key && alt ? alt : key; commit(); } },
    label, state.sort === key ? ' ↓' : state.sort === alt ? ' ↑' : '');
  const chips = (axisId, e) => h('div', { class: 'chips' }, shown(e, axisId).map((v) => tagChip(axisId, v)));
  const body = h('tbody');
  for (const e of list) {
    body.append(h('tr', { onclick: () => { state.entry = e.id; commit({ push: true }); } },
      h('td', { class: 'name' }, h('button', { type: 'button', class: 'link-btn', style: { color: 'inherit', font: 'inherit' } }, e.name || e.title), ' ', reviewMark(e.id)),
      h('td', { class: 'num' }, e._date),
      h('td', null, chips('paradigm', e)),
      h('td', null, chips('form', e)),
      h('td', null, chips('hierarchy', e)),
      h('td', null, chips('coupling', e)),
      h('td', null, chips('improvement_depth', e), chips('improvement_target', e)),
      h('td', null, chips('eval', e)),
      h('td', null, e.models.slice(0, 3).join(', ')),
      h('td', null, h('span', { style: { display: 'inline-flex', gap: '8px' } }, linkList(e)))));
  }
  return h('div', { class: 'table-wrap' }, h('table', { class: 'list' },
    h('thead', null, h('tr', null,
      h('th', { scope: 'col' }, sortBtn('Name', 'name')),
      h('th', { scope: 'col' }, sortBtn('Released', 'date', 'old')),
      h('th', { scope: 'col' }, 'Keyword'), h('th', { scope: 'col' }, 'Form'), h('th', { scope: 'col' }, 'Hierarchy'), h('th', { scope: 'col' }, 'Coupling'),
      h('th', { scope: 'col' }, 'Improvement'), h('th', { scope: 'col' }, 'Evaluation'), h('th', { scope: 'col' }, 'Models'), h('th', { scope: 'col' }, 'Links'))),
    body));
}

function updateBrowse() {
  if (document.activeElement !== ui.search) ui.search.value = state.q;
  ui.sort.value = state.sort;
  ui.review.value = state.review;
  ui.layoutSeg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.layout === state.layout)));
  ui.reviewCount.textContent = `${reviews.count()} of ${ENTRIES.length} reviewed`;
  ui.summary.replaceChildren(filterSummary(ENTRIES.length));
  if (!CURRENT.length) {
    ui.results.replaceChildren(h('p', { class: 'empty' }, 'Nothing matches these filters. ',
      h('button', { type: 'button', class: 'link-btn', onclick: () => { clearFilters(); commit(); } }, 'Clear all filters')));
    return;
  }
  ui.results.replaceChildren(state.layout === 'table' ? listTable(CURRENT) : h('div', { class: 'cards' }, CURRENT.map(card)));
}

function exportReviews() {
  const payload = { site: TAX.title, exported_at: new Date().toISOString(), reviews: {} };
  for (const [id, r] of Object.entries(reviews.data)) payload.reviews[id] = { name: BY_ID.get(id)?.name ?? null, status: r.s || null, note: r.n || null, updated: r.t || null };
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
  const a = h('a', { href: url, download: `physical-harness-review-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function importReviews(ev) {
  const file = ev.target.files?.[0];
  ev.target.value = '';
  if (!file) return;
  try {
    const obj = JSON.parse(await file.text());
    const src = obj.reviews && typeof obj.reviews === 'object' ? obj.reviews : obj;
    let n = 0;
    for (const [id, r] of Object.entries(src)) {
      if (!r || typeof r !== 'object') continue;
      const status = ['keep', 'unsure', 'drop'].includes(r.status ?? r.s) ? (r.status ?? r.s) : undefined;
      const note = typeof (r.note ?? r.n) === 'string' ? (r.note ?? r.n) : undefined;
      if (!status && !note) continue;
      reviews.data[id] = { s: status, n: note, t: r.updated || r.t || new Date().toISOString() };
      n += 1;
    }
    reviews.save();
    render();
    ui.reviewCount.textContent = `Imported ${n} review marks`;
  } catch {
    ui.reviewCount.textContent = 'That file could not be read as review JSON';
  }
}

// ---------------------------------------------------------------- matrix

function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
function inkOn(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 'var(--ink)';
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.32 ? '#0b0b0b' : '#ffffff';
}

function mountMatrix(main) {
  const pick = (key) => h('select', { class: 'ctl', onchange: (ev) => { state[key] = ev.target.value; commit(); } }, AXES.map((ax) => h('option', { value: ax.id }, ax.label)));
  ui.mr = pick('mr'); ui.mc = pick('mc');
  ui.mu = h('input', { type: 'checkbox', onchange: (ev) => { state.mu = ev.target.checked; commit(); } });
  ui.summary = h('div');
  ui.matrix = h('div', { style: { overflowX: 'auto' } });
  ui.matrixNote = h('p', { class: 'hint' });
  main.replaceChildren(
    h('div', { class: 'toolbar only-mobile' }, h('button', { type: 'button', class: 'ghost', onclick: () => toggleFacetPanel(true) }, 'Filters')),
    ui.summary,
    h('section', { class: 'panel' },
      h('div', { class: 'panel-head' },
        h('div', { class: 'grow' }, h('h2', null, 'Where the work sits'),
          h('p', { class: 'lede' }, 'Entries counted by two axes at once. Dense cells are crowded ground; empty cells are either gaps or combinations that do not make sense. Select a cell to list its entries.')),
        h('label', { class: 'field' }, 'Rows', ui.mr),
        h('label', { class: 'field' }, 'Columns', ui.mc),
        h('button', { type: 'button', class: 'ghost', onclick: () => { [state.mr, state.mc] = [state.mc, state.mr]; commit(); } }, 'Swap')),
      h('label', { class: 'opt', style: { paddingLeft: '0', marginBottom: '8px', width: 'max-content' } }, ui.mu, 'Also show “not applicable” and “unknown”'),
      ui.matrix,
      h('div', { class: 'scale', 'aria-hidden': 'true' }, 'Fewer', [1, 2, 3, 4, 5, 6].map((i) => h('i', { style: { background: `var(--seq-${i})` } })), 'More'),
      ui.matrixNote));
}

function updateMatrix() {
  if (!axisOf(state.mr)) state.mr = 'paradigm';
  if (!axisOf(state.mc)) state.mc = 'hierarchy';
  ui.mr.value = state.mr; ui.mc.value = state.mc; ui.mu.checked = state.mu;
  ui.summary.replaceChildren(filterSummary(ENTRIES.length));
  const rowAx = axisOf(state.mr); const colAx = axisOf(state.mc);
  const grid = new Map(); const rowTot = new Map(); const colTot = new Map();
  for (const e of CURRENT) {
    const rs = vals(e, rowAx.id); const cs = vals(e, colAx.id);
    for (const r of rs) rowTot.set(r, (rowTot.get(r) || 0) + 1);
    for (const c of cs) colTot.set(c, (colTot.get(c) || 0) + 1);
    for (const r of rs) for (const c of cs) {
      const k = `${r}\u0000${c}`;
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(e);
    }
  }
  const keep = (tot) => (v) => (!v.extra || tot.get(v.id)) && (state.mu || !v.muted);
  const rows = rowAx.values.filter(keep(rowTot));
  const cols = colAx.values.filter(keep(colTot));
  const max = Math.max(1, ...[...grid.values()].map((l) => l.length));
  const step = (n) => (n <= 0 ? 0 : max === 1 ? 4 : 1 + Math.round(((n - 1) / (max - 1)) * 5));

  const table = h('table', { class: 'matrix' });
  table.append(h('caption', { style: { captionSide: 'top', textAlign: 'left', color: 'var(--ink-2)', fontSize: '12px', paddingBottom: '6px' } },
    `${rowAx.label} (rows) by ${colAx.label} (columns), ${CURRENT.length} entries`));
  table.append(h('thead', null, h('tr', null, h('td'),
    cols.map((c) => h('th', { scope: 'col', title: c.desc || c.long || null }, c.label)), h('th', { scope: 'col', class: 'tot' }, 'Entries'))));
  const body = h('tbody');
  for (const r of rows) {
    const tr = h('tr', null, h('th', { scope: 'row', title: r.desc || r.long || null },
      rowAx.id === 'paradigm' ? h('span', { class: `dot s${r.slot || 0}`, style: { marginRight: '6px' }, 'aria-hidden': 'true' }) : null, r.label));
    for (const c of cols) {
      const list = grid.get(`${r.id}\u0000${c.id}`) || [];
      const n = list.length;
      if (!n) { tr.append(h('td', null, h('span', { class: 'cell zero', 'aria-label': `${r.label}, ${c.label}: none` }, '·'))); continue; }
      const bg = cssVar(`--seq-${step(n)}`);
      const btn = h('button', { type: 'button', class: 'cell', style: { background: bg, color: inkOn(bg) },
        'aria-label': `${r.label}, ${c.label}: ${n} ${n === 1 ? 'entry' : 'entries'}. Show them.`,
        onclick: () => {
          state.filters[rowAx.id] = new Set([r.id]); state.filters[colAx.id] = new Set([c.id]);
          if (rowAx.id === colAx.id) state.filters[rowAx.id] = new Set([r.id, c.id]);
          state.view = 'browse'; tip.hide(); commit({ push: true });
        } }, String(n));
      bindTip(btn, () => [
        h('div', { class: 'tt-title' }, `${r.label} × ${c.label}`),
        h('div', { class: 'tt-row' }, h('b', null, String(n)), h('span', { class: 'lab' }, n === 1 ? 'entry' : 'entries')),
        h('div', { class: 'tt-note' }, sortEntries(list).slice(0, 6).map((e) => e.name).join(', ') + (n > 6 ? `, and ${n - 6} more` : ''))]);
      tr.append(h('td', null, btn));
    }
    tr.append(h('td', { class: 'tot' }, String(rowTot.get(r.id) || 0)));
    body.append(tr);
  }
  body.append(h('tr', null, h('th', { scope: 'row', class: 'tot' }, 'Entries'), cols.map((c) => h('td', { class: 'tot', style: { textAlign: 'center' } }, String(colTot.get(c.id) || 0))), h('td', { class: 'tot' }, String(CURRENT.length))));
  table.append(body);
  ui.matrix.replaceChildren(table);
  ui.matrixNote.textContent = 'Row and column totals count entries with that value. '
    + (rowAx.multi || colAx.multi ? 'An entry can carry several values on a multi-valued axis, so cells can add up to more than a total. ' : '')
    + (state.mu ? '' : 'Surveys, benchmarks and other work where an axis does not apply are not shown as a row or column.');
}

// ---------------------------------------------------------------- timeline

const qLabel = (k) => `${k.slice(0, 4)} Q${k.slice(5)}`;
function niceStep(max, target = 4) {
  const raw = Math.max(1, max) / target;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  return Math.max(1, (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow);
}

function mountTimeline(main) {
  ui.summary = h('div');
  ui.legend = h('div', { class: 'legend' });
  ui.chart = h('div');
  ui.tlNote = h('p', { class: 'hint' });
  ui.tlTable = h('div');
  ui.tlList = h('section', { class: 'panel' });
  main.replaceChildren(
    h('div', { class: 'toolbar only-mobile' }, h('button', { type: 'button', class: 'ghost', onclick: () => toggleFacetPanel(true) }, 'Filters')),
    ui.summary,
    h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('div', { class: 'grow' }, h('h2', null, 'When the work appeared'),
        h('p', { class: 'lede' }, 'Keyword tags per quarter of first release. Select a quarter to list what came out then. Surveys and benchmarks carry the keywords they cover; filter by Type to count systems only.'))),
      ui.legend, ui.chart, ui.tlNote,
      h('details', { style: { marginTop: '10px' } }, h('summary', { style: { cursor: 'pointer', color: 'var(--ink-2)', fontSize: '12.5px' } }, 'Show as a table'), ui.tlTable)),
    ui.tlList);
}

function updateTimeline() {
  ui.summary.replaceChildren(filterSummary(ENTRIES.length));
  const series = axisOf('paradigm').values.filter((v) => v.slot);
  const dated = CURRENT.filter((e) => e._year && e._q);
  const undated = CURRENT.length - dated.length;
  ui.legend.replaceChildren(...series.map((sv) => h('span', null, h('i', { class: 'sw', style: { background: `var(--series-${sv.slot})` } }), sv.long ? `${sv.label} · ${sv.long}` : sv.label)));
  if (!dated.length) {
    ui.chart.replaceChildren(h('p', { class: 'empty' }, 'No dated entries match these filters.'));
    ui.tlTable.replaceChildren(); ui.tlList.hidden = true; ui.tlNote.textContent = '';
    return;
  }
  const idx = (e) => e._year * 4 + (e._q - 1);
  const lo = Math.min(...dated.map(idx)); const hi = Math.max(...dated.map(idx));
  const buckets = [];
  for (let i = lo; i <= hi; i += 1) buckets.push({ key: `${Math.floor(i / 4)}Q${(i % 4) + 1}`, year: Math.floor(i / 4), q: (i % 4) + 1, entries: [], counts: new Map() });
  for (const e of dated) {
    const b = buckets[idx(e) - lo];
    b.entries.push(e);
    for (const p of e.paradigm) b.counts.set(p, (b.counts.get(p) || 0) + 1);
  }
  for (const b of buckets) b.total = series.reduce((sum, sv) => sum + (b.counts.get(sv.id) || 0), 0);
  if (state.tq && !buckets.some((b) => b.key === state.tq)) state.tq = null;

  const W = Math.max(560, Math.floor(ui.chart.clientWidth || 900));
  const M = { l: 34, r: 8, t: 10, b: 40 }; const PH = 240; const H = M.t + PH + M.b;
  const band = (W - M.l - M.r) / buckets.length;
  const barW = Math.max(6, Math.min(24, band * 0.62));
  const maxTotal = Math.max(1, ...buckets.map((b) => b.total));
  const stepY = niceStep(maxTotal, 5); const top = Math.ceil(maxTotal / stepY) * stepY;
  const y = (v) => M.t + PH - (v / top) * PH;
  const svg = s('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img',
    'aria-label': `Stacked columns: keyword tags per quarter from ${qLabel(buckets[0].key)} to ${qLabel(buckets[buckets.length - 1].key)}. The same numbers are in the table below.` });
  for (let v = 0; v <= top; v += stepY) {
    svg.append(s('line', { class: v === 0 ? 'base' : 'grid', x1: M.l, x2: W - M.r, y1: y(v), y2: y(v) }));
    svg.append(s('text', { class: 'tick', x: M.l - 6, y: y(v) + 3.5, 'text-anchor': 'end' }, String(v)));
  }
  const showQ = band >= 30;
  buckets.forEach((b, i) => {
    const x0 = M.l + i * band; const cx = x0 + band / 2;
    if (b.key === state.tq) svg.append(s('rect', { class: 'sel', x: x0 + 1, y: M.t, width: band - 2, height: PH, rx: 4 }));
    let acc = 0;
    const present = series.filter((sv) => b.counts.get(sv.id));
    present.forEach((sv, j) => {
      const n = b.counts.get(sv.id);
      const yBottom = y(acc); const yTop = y(acc + n);
      acc += n;
      const isTop = j === present.length - 1;
      const gap = j === 0 ? 0 : 2;                    // 2px surface gap between stacked segments
      const hgt = Math.max(1, yBottom - yTop - gap);
      const yy = yTop; const x = cx - barW / 2;
      const r = isTop ? Math.min(4, hgt, barW / 2) : 0;
      const d = r
        ? `M${x},${yy + hgt}V${yy + r}Q${x},${yy} ${x + r},${yy}H${x + barW - r}Q${x + barW},${yy} ${x + barW},${yy + r}V${yy + hgt}Z`
        : `M${x},${yy}H${x + barW}V${yy + hgt}H${x}Z`;
      svg.append(s('path', { d, fill: `var(--series-${sv.slot})` }));
    });
    if (showQ) svg.append(s('text', { x: cx, y: M.t + PH + 14, 'text-anchor': 'middle' }, `Q${b.q}`));
    if (b.q === 1 || i === 0) {
      svg.append(s('text', { x: showQ ? x0 + 2 : cx, y: M.t + PH + (showQ ? 30 : 16), 'text-anchor': showQ ? 'start' : 'middle', style: 'font-weight:600' }, String(b.year)));
      if (i > 0) svg.append(s('line', { class: 'grid', x1: x0, x2: x0, y1: M.t + PH, y2: M.t + PH + 32 }));
    }
    const hit = s('rect', { class: `hit${b.key === state.tq ? ' on' : ''}`, x: x0, y: M.t, width: band, height: PH + 18, rx: 4, tabindex: 0, role: 'button',
      'aria-label': `${qLabel(b.key)}: ${b.entries.length} ${b.entries.length === 1 ? 'entry' : 'entries'}. ${series.filter((sv) => b.counts.get(sv.id)).map((sv) => `${sv.label} ${b.counts.get(sv.id)}`).join(', ')}` });
    const choose = () => { state.tq = state.tq === b.key ? null : b.key; commit(); };
    hit.addEventListener('click', choose);
    hit.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); choose(); } });
    bindTip(hit, () => [
      h('div', { class: 'tt-title' }, `${qLabel(b.key)} · ${b.entries.length} ${b.entries.length === 1 ? 'entry' : 'entries'}`),
      ...series.filter((sv) => b.counts.get(sv.id)).map((sv) => h('div', { class: 'tt-row' },
        h('b', null, String(b.counts.get(sv.id))), h('span', { class: 'key', style: { background: `var(--series-${sv.slot})` } }), h('span', { class: 'lab' }, sv.label))),
      b.entries.length ? null : h('div', { class: 'tt-note' }, 'Nothing first released in this quarter')]);
    svg.append(hit);
  });
  ui.chart.replaceChildren(svg);
  ui.tlNote.textContent = 'An entry with two keywords is counted once under each, so a column can be taller than its number of entries.'
    + (undated ? ` ${undated} matching ${undated === 1 ? 'entry has' : 'entries have'} no month and ${undated === 1 ? 'is' : 'are'} left out.` : '');

  const tbody = h('tbody');
  for (const b of buckets) tbody.append(h('tr', null, h('th', { scope: 'row' }, qLabel(b.key)),
    series.map((sv) => h('td', { class: 'num', style: { fontVariantNumeric: 'tabular-nums' } }, String(b.counts.get(sv.id) || 0))), h('td', { style: { fontVariantNumeric: 'tabular-nums' } }, String(b.entries.length))));
  ui.tlTable.replaceChildren(h('div', { class: 'table-wrap', style: { marginTop: '8px' } }, h('table', null,
    h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Quarter'), series.map((sv) => h('th', { scope: 'col' }, sv.label)), h('th', { scope: 'col' }, 'Entries'))), tbody)));

  const chosen = buckets.find((b) => b.key === state.tq);
  ui.tlList.hidden = !chosen;
  if (chosen) {
    ui.tlList.replaceChildren(
      h('div', { class: 'panel-head' }, h('div', { class: 'grow' }, h('h2', null, `First released in ${qLabel(chosen.key)}`),
        h('p', { class: 'lede' }, `${chosen.entries.length} ${chosen.entries.length === 1 ? 'entry' : 'entries'} under the current filters.`))),
      chosen.entries.length ? h('div', { class: 'cards' }, sortEntries(chosen.entries).map(card)) : h('p', { class: 'empty' }, 'Nothing in this quarter.'));
  }
}

// ---------------------------------------------------------------- taxonomy

function mountTaxonomy(main) {
  const total = new Map();
  for (const ax of AXES) { const m = new Map(); for (const e of ENTRIES) for (const v of vals(e, ax.id)) m.set(v, (m.get(v) || 0) + 1); total.set(ax.id, m); }
  const go = (axisId, v) => { clearFilters(); state.filters[axisId] = new Set([v]); state.view = 'browse'; commit({ push: true }); };

  const intro = h('section', { class: 'panel prose' }, h('h2', { style: { marginBottom: '8px' } }, 'How this survey is organised'), (TAX.intro || []).map((p) => h('p', null, p)));
  const map = TAX.keyword_map?.length ? h('section', { class: 'panel' },
    h('h2', null, 'What each keyword is anchored on'),
    h('p', { class: 'lede', style: { marginBottom: '10px' } }, 'Each keyword is anchored on a different axis, which is why they are tags and not exclusive categories. The last two columns test that against the tagged entries, in both directions. A keyword that is high in both is simply a value of its axis; one that is high only in the first is a narrower label that authors apply to part of that region. The same reader assigned the keyword and the axis value for an entry, so treat these as a consistency check and not as independent evidence.'),
    h('div', { class: 'table-wrap' }, h('table', null,
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Keyword'), h('th', { scope: 'col' }, 'Anchored on'), h('th', { scope: 'col' }, 'Defined by'), h('th', { scope: 'col' }, 'Expected values'),
        h('th', { scope: 'col', title: 'Tagged systems with this keyword whose value on the anchoring axis is one of the expected ones. Entries where the axis is not applicable or unknown are left out.' }, 'Keyword implies value'),
        h('th', { scope: 'col', title: 'Entries with one of the expected values on the anchoring axis that also carry this keyword.' }, 'Value implies keyword'))),
      h('tbody', null, TAX.keyword_map.map((k) => {
        const tagged = ENTRIES.filter((e) => e.paradigm.includes(k.keyword) && vals(e, k.axis).some((v) => !isMuted(k.axis, v)));
        const agree = tagged.filter((e) => vals(e, k.axis).some((v) => (k.typical || []).includes(v))).length;
        const region = ENTRIES.filter((e) => vals(e, k.axis).some((v) => (k.typical || []).includes(v)));
        const named = region.filter((e) => e.paradigm.includes(k.keyword)).length;
        const share = (a, b) => (b ? `${a} of ${b} (${Math.round((100 * a) / b)}%)` : 'no tagged entries');
        const num = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
        return h('tr', null,
          h('td', null, kwChip(k.keyword, { button: true, onclick: () => go('paradigm', k.keyword) })),
          h('td', { style: { whiteSpace: 'nowrap' } }, axisOf(k.axis)?.label || k.axis),
          h('td', null, k.defined_by),
          h('td', null, h('div', { class: 'chips' }, (k.typical || []).map((v) => tagChip(k.axis, v, { button: true, onclick: () => go(k.axis, v) })))),
          h('td', { style: num }, share(agree, tagged.length)),
          h('td', { style: num }, share(named, region.length)));
      }))))) : null;
  const open = TAX.open_axes?.length ? h('section', { class: 'panel' },
    h('h2', null, 'Axes proposed but not tagged yet'),
    h('p', { class: 'lede', style: { marginBottom: '10px' } }, 'Distinctions the literature search kept running into. They are candidates for the next version of the taxonomy; no entry carries them today.'),
    h('div', { class: 'table-wrap' }, h('table', null,
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Axis'), h('th', { scope: 'col' }, 'Possible values'), h('th', { scope: 'col' }, 'Why it matters'), h('th', { scope: 'col' }, 'Raised by'))),
      h('tbody', null, TAX.open_axes.map((o) => h('tr', null,
        h('td', { style: { fontWeight: '600', whiteSpace: 'nowrap' } }, o.name), h('td', null, o.values), h('td', null, o.why), h('td', { style: { whiteSpace: 'nowrap', color: 'var(--ink-2)' } }, o.from))))))) : null;

  const cards = AXES.filter((ax) => ax.id !== 'year').map((ax) => h('section', { class: 'panel axis-card' },
    h('h3', null, ax.label, ax.multi ? h('span', { class: 'badge', style: { marginLeft: '8px', fontWeight: '400' } }, 'multi-valued') : null),
    h('p', { class: 'q' }, ax.question || ''),
    h('table', { class: 'axis-table' }, h('tbody', null, ax.values.filter((v) => !v.extra || total.get(ax.id).get(v.id)).map((v) => h('tr', null,
      h('td', { class: 'v' }, tagChip(ax.id, v.id, { button: true, onclick: () => go(ax.id, v.id) })),
      h('td', { class: 'd' }, [v.long, v.desc].filter(Boolean).join('. ') || (v.extra ? 'Used by an entry but not yet defined in the taxonomy.' : '')),
      h('td', { class: 'n' }, String(total.get(ax.id).get(v.id) || 0))))))));

  if (safeUrl(TAX.report?.url)) intro.append(h('p', null, h('a', { href: safeUrl(TAX.report.url), target: '_blank', rel: 'noopener' }, TAX.report.label || 'Read the written survey')));
  const foot = h('p', { class: 'hint', style: { marginTop: '4px' } }, `Data last updated ${TAX.updated || ''}. `,
    safeUrl(TAX.repo) ? h('a', { href: `${safeUrl(TAX.repo)}/issues/new`, target: '_blank', rel: 'noopener' }, 'Propose a change on GitHub') : null);
  main.replaceChildren(...[intro, map, ...cards, open, foot].filter(Boolean));
}

// ---------------------------------------------------------------- drawer

function renderDrawer() {
  const drawer = $('#drawer'); const scrim = $('#scrim');
  const e = state.entry ? BY_ID.get(state.entry) : null;
  if (!e) { drawer.hidden = true; scrim.hidden = true; drawer.replaceChildren(); return; }
  const wasOpen = !drawer.hidden && drawer.dataset.id === e.id;
  const noteHadFocus = document.activeElement?.id === 'review-note';
  const pos = CURRENT.findIndex((x) => x.id === e.id);
  const go = (delta) => { const next = CURRENT[pos + delta]; if (next) { state.entry = next.id; commit(); } };
  const close = () => { state.entry = null; commit({ push: true }); };
  const r = reviews.get(e.id) || {};

  const bar = h('div', { class: 'drawer-bar' },
    h('button', { type: 'button', class: 'btn', disabled: pos <= 0, onclick: () => go(-1), 'aria-label': 'Previous entry' }, '←'),
    h('button', { type: 'button', class: 'btn', disabled: pos < 0 || pos >= CURRENT.length - 1, onclick: () => go(1), 'aria-label': 'Next entry' }, '→'),
    h('span', { class: 'pos' }, pos >= 0 ? `${pos + 1} / ${CURRENT.length}` : 'outside the current filters'),
    h('span', { class: 'spacer' }),
    safeUrl(TAX.repo) ? h('a', { class: 'ghost', target: '_blank', rel: 'noopener',
      href: `${safeUrl(TAX.repo)}/issues/new?title=${encodeURIComponent(`Entry: ${e.name}`)}&body=${encodeURIComponent(`Entry id: ${e.id}\n\nWhat should change:\n`)}` }, 'Suggest an edit') : null,
    h('button', { type: 'button', class: 'btn', id: 'drawer-close', onclick: close, 'aria-label': 'Close details' }, '✕'));

  const sec = (title, text) => (text ? h('div', { class: 'sec' }, h('h4', null, title), h('p', null, text)) : null);
  const addFilter = (axisId, v) => () => { toggleFilter(axisId, v, true); commit(); };
  const tagRows = [];
  for (const ax of AXES) {
    if (ax.id === 'year') continue;
    const vs = vals(e, ax.id);
    if (!vs.length) continue;
    tagRows.push(h('dt', null, ax.label), h('dd', null, h('div', { class: 'chips' }, vs.map((v) => tagChip(ax.id, v, { button: true, onclick: addFilter(ax.id, v) })))));
  }
  const plain = (label, list) => (list.length ? [h('dt', null, label), h('dd', null, list.join(', '))] : []);
  const arxivUrl = e.arxiv && /^[\w.\-/]+$/.test(e.arxiv) ? `https://arxiv.org/abs/${e.arxiv}` : null;
  const src = safeUrl(e.source_url);

  const setStatus = (st) => { reviews.set(e.id, { s: r.s === st ? undefined : st }); render(); };
  const note = h('textarea', { id: 'review-note', placeholder: 'Your note on this entry (kept in this browser)', 'aria-label': 'Review note',
    oninput: (ev) => { reviews.set(e.id, { n: ev.target.value || undefined }); } }, r.n || '');
  note.addEventListener('change', () => render());

  const body = h('div', { class: 'drawer-body' },
    h('div', null,
      h('h2', null, e.name || e.title),
      e.title && e.title !== e.name ? h('p', { class: 'full-title' }, e.title) : null,
      h('p', { class: 'meta' }, [e.authors, e.org.join(', '), e._date, e.venue].filter(Boolean).join(' · '))),
    h('div', { class: 'btn-row' }, linkList(e, 'btn'),
      arxivUrl && !Object.values(e.links).some((u) => String(u).includes(e.arxiv)) ? h('a', { class: 'btn', href: arxivUrl, target: '_blank', rel: 'noopener' }, `arXiv ${e.arxiv}`) : null),
    sec('Summary', e.summary),
    sec('Harness', e.harness),
    sec('Reported results', e.results),
    sec('Limits', e.limitations),
    h('div', { class: 'sec' }, h('h4', null, 'Tags'), h('dl', { class: 'tags' }, tagRows, plain('Models', e.models), plain('Benchmarks', e.benchmarks))),
    sec('Notes', e.notes),
    h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } }, e.verified
      ? h('span', { class: 'status-ok' }, 'Checked against ', src ? h('a', { href: src, target: '_blank', rel: 'noopener' }, 'the source page') : 'a primary source')
      : h('span', { class: 'status-warn' }, 'Not yet checked against a primary source'),
      e.tag_confidence ? h('span', { class: 'unverified' }, { high: 'Tags: high confidence, taken from the method description', medium: 'Tags: medium confidence, read from the abstract or project page', low: 'Tags: low confidence, mostly inferred' }[e.tag_confidence] || '') : null,
      arr(e.tag_conflicts).filter((c) => c && c.axis).map((c) => h('span', { class: 'status-warn' },
        `Two readings disagreed on ${(axisOf(c.axis)?.label || c.axis).toLowerCase()}: kept ${labelOf(c.axis, c.kept)}, the other said ${arr(c.also).map((v) => labelOf(c.axis, v)).join(' or ')}`))),
    h('div', { class: 'review' },
      h('div', { class: 'sec' }, h('h4', null, 'My review')),
      h('div', { class: 'btn-row' }, ['keep', 'unsure', 'drop'].map((st) => h('button', { type: 'button', class: 'btn', 'aria-pressed': String(r.s === st), onclick: () => setStatus(st) },
        h('span', { class: `mark ${st}`, 'aria-hidden': 'true' }), REVIEW_LABEL[st]))),
      note,
      h('p', { class: 'hint' }, h('kbd', null, '←'), ' ', h('kbd', null, '→'), ' move through the list · ', h('kbd', null, '1'), ' keep · ', h('kbd', null, '2'), ' unsure · ', h('kbd', null, '3'), ' drop · ', h('kbd', null, 'Esc'), ' close')));

  const scrollTop = wasOpen ? $('.drawer-body', drawer)?.scrollTop || 0 : 0;
  drawer.replaceChildren(bar, body);
  drawer.dataset.id = e.id;
  drawer.hidden = false; scrim.hidden = false;
  body.scrollTop = scrollTop;
  if (noteHadFocus && wasOpen) { note.focus(); note.setSelectionRange(note.value.length, note.value.length); }
  else if (!wasOpen) $('#drawer-close', drawer).focus({ preventScroll: true });
}

// ---------------------------------------------------------------- shell

function toggleFacetPanel(open) { $('#facets').classList.toggle('open', open); }

function render() {
  CURRENT = sortEntries(ENTRIES.filter((e) => matches(e)));
  document.querySelectorAll('.tabs button').forEach((b) => { if (b.dataset.view === state.view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  $('#layout').classList.toggle('no-facets', state.view === 'taxonomy');
  const main = $('#main');
  if (state.view !== 'taxonomy') renderFacets();
  if (ui.mounted !== state.view) {
    tip.hide();
    ({ browse: mountBrowse, matrix: mountMatrix, timeline: mountTimeline, taxonomy: mountTaxonomy })[state.view](main);
    ui.mounted = state.view;
    window.scrollTo(0, 0);
  }
  ({ browse: updateBrowse, matrix: updateMatrix, timeline: updateTimeline, taxonomy: () => {} })[state.view]();
  renderDrawer();
}

function effectiveTheme() {
  const t = document.documentElement.getAttribute('data-theme');
  if (t === 'light' || t === 'dark') return t;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

async function init() {
  tip.el = $('#tooltip');
  reviews.load();
  let entries;
  try {
    [TAX, entries] = await Promise.all(['data/taxonomy.json', 'data/entries.json'].map((u) => fetch(u, { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); })));
  } catch (err) {
    $('#main').replaceChildren(h('p', { class: 'loading' }, `The survey data could not be loaded (${err.message}). Reload the page to try again.`));
    return;
  }
  ENTRIES = normalise(entries);
  buildAxes();
  for (const e of ENTRIES) { e._text = searchText(e); BY_ID.set(e.id, e); }
  $('#site-title').textContent = TAX.title || 'Awesome Physical Harness';
  $('#site-sub').textContent = `${TAX.subtitle || ''} · ${ENTRIES.length} entries · updated ${TAX.updated || ''}`;
  const repo = safeUrl(TAX.repo);
  if (repo) $('#repo-link').href = repo; else $('#repo-link').hidden = true;

  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => { state.view = b.dataset.view; state.entry = null; commit({ push: true }); }));
  $('#theme-toggle').addEventListener('click', () => {
    const next = effectiveTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('aph-theme', next); } catch { /* ignore */ }
    render();
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => render());
  $('#scrim').addEventListener('click', () => { state.entry = null; commit({ push: true }); });
  document.addEventListener('click', (ev) => { const f = $('#facets'); if (f.classList.contains('open') && !f.contains(ev.target) && !ev.target.closest('.only-mobile')) toggleFacetPanel(false); });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') { if ($('#facets').classList.contains('open')) toggleFacetPanel(false); else if (state.entry) { state.entry = null; commit({ push: true }); } return; }
    if (!state.entry || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName)) return;
    const pos = CURRENT.findIndex((x) => x.id === state.entry);
    if (ev.key === 'ArrowRight' && CURRENT[pos + 1]) { state.entry = CURRENT[pos + 1].id; commit(); }
    else if (ev.key === 'ArrowLeft' && pos > 0) { state.entry = CURRENT[pos - 1].id; commit(); }
    else if (['1', '2', '3'].includes(ev.key)) { const st = ['keep', 'unsure', 'drop'][Number(ev.key) - 1]; const cur = reviews.get(state.entry); reviews.set(state.entry, { s: cur?.s === st ? undefined : st }); render(); }
  });
  let resizeTimer = null;
  addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (state.view === 'timeline') render(); }, 150); });
  addEventListener('popstate', () => { readHash(); render(); });
  addEventListener('hashchange', () => { readHash(); render(); });

  readHash();
  render();
}

init();

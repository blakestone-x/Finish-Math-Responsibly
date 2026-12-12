'use strict';
(() => {
  const byId = id => document.getElementById(id);
  const make = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    return el;
  };
  const vector = (tag, attrs) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    return el;
  };
  const shapes = {
    down: 'm6 9 6 6 6-6',
    prev: 'm15 6-6 6 6 6',
    next: 'm9 6 6 6-6 6',
    south: 'M12 4v16m-6-6 6 6 6-6',
    arrow: 'M4 12h16m-6-6 6 6-6 6',
    external: 'M6 18 18 6M7 6h11v11',
    search: 'M21 21l-5-5m2-6a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
    link: 'M9 15l6-6m-4-2 3-3a4.95 4.95 0 0 1 7 7l-3 3m-5 3-3 3a4.95 4.95 0 0 1-7-7l3-3',
    plus: 'M5 12h14M12 5v14',
    bookmark: 'M5 21V5q0-2 2-2h10q2 0 2 2v16l-7-5Z',
    moon: 'M21 14A9 9 0 0 1 10 3a9.2 9.2 0 1 0 11 11Z',
    sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5M19 5l-1.5 1.5M5 19l1.5-1.5M19 19l-1.5-1.5M17 12a5 5 0 1 0-10 0 5 5 0 0 0 10 0Z'
  };
  function icon(name) {
    const svg = vector('svg', {viewBox:'0 0 24 24', fill:'none', stroke:'currentColor',
      'stroke-width':1.8, 'stroke-linecap':'round', 'stroke-linejoin':'round', 'aria-hidden':'true'});
    svg.append(vector('path', {d:shapes[name]}));
    return svg;
  }
  for (const el of document.querySelectorAll('[data-icon]')) el.append(icon(el.dataset.icon));

  const systemTheme = matchMedia('(prefers-color-scheme: dark)');
  function setTheme(value) {
    const dark = value === 'dark';
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    const button = byId('theme');
    button.replaceChildren(icon(dark ? 'sun' : 'moon'));
    button.title = dark ? 'Use light mode' : 'Use dark mode';
    button.setAttribute('aria-label', button.title);
  }
  function syncTheme() {
    let theme;
    try { theme = JSON.parse(localStorage.getItem('fmr-theme')); } catch {}
    setTheme(['dark','light'].includes(theme) ? theme : systemTheme.matches ? 'dark' : 'light');
  }
  syncTheme();
  systemTheme.addEventListener('change', syncTheme);
  window.addEventListener('storage', syncTheme);
  byId('theme').onclick = () => {
    const value = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    setTheme(value);
    try { localStorage.setItem('fmr-theme', JSON.stringify(value)); } catch {}
  };

  // Only KaTeX receives TeX. Prose, titles and credits always enter as text.
  function prose(text, cls = '') {
    const p = make('p', cls);
    String(text || '').split(/(\$[^$\n]+\$)/).forEach((piece, i) => {
      if (i % 2) {
        const formula = make('span', 'formula');
        try {
          katex.render(piece.slice(1, -1), formula, {
            output:'mathml', trust:false, strict:'error', maxExpand:300, maxSize:6
          });
          p.append(formula);
          return;
        } catch { /* Keep the source expression readable. */ }
      }
      p.append(piece);
    });
    return p;
  }
  function link(href, label, cls, glyph) {
    const a = make('a', cls, label);
    a.href = href;
    if (glyph) a.append(icon(glyph));
    return a;
  }
  const record = id => 'index.html#p/' + encodeURIComponent(id);
  function atlasURL(id, edge, view = 'current') {
    const params = new URLSearchParams({problem:id});
    if (edge) {
      params.set('related', edge.id);
      params.set('relation', edge.type);
    }
    if (view !== 'current') params.set('view', view);
    return 'history.html?' + params;
  }

  // Compact labels avoid loading the whole catalog. An explicit guide title
  // takes precedence, and newly added IDs remain navigable.
  const labels = new Map(Object.entries({
    'mo-172723':'Near-isometries of the cube',
    'Hadamard.HadamardConjecture':'Hadamard’s conjecture',
    'GoldbachConjecture.goldbach':'Goldbach’s conjecture',
    'TernaryGoldbachConjecture.ternaryGoldbach':'Ternary Goldbach theorem',
    'TwinPrimes.twin_primes':'Twin prime conjecture',
    'Erdos969.erdos_969.variants.prime_number_theorem':'Prime number theorem',
    'Erdos969.erdos_969':'Erdős problem 969',
    'CollatzConjecture.collatz_conjecture':'Collatz conjecture',
    'ComplexityTheory.P_ne_NP':'P ≠ NP',
    'ComplexityTheory.NP_ne_coNP':'NP ≠ coNP',
    'ComplexityTheory.coP_eq_P':'coP = P',
    'ComplexityTheory.P_eq_BPP':'P = BPP',
    'ComplexityTheory.P_subset_BPP':'P ⊆ BPP',
    'opg-p-vs-np':'P vs. NP · Open Problem Garden',
    'opg-p-vs-bpp':'P vs. BPP · Open Problem Garden',
    'ABC.abc':'abc conjecture',
    'ABC.abc.variants.quality':'abc via quality',
    'ABC.abc.variants.lt_constant_mul':'abc with a constant',
    'RamseyNumbers.ramsey_number_five_five':'Ramsey number R(5, 5)',
    'RamseyNumbers.ramsey_number_four_five':'Ramsey number R(4, 5)',
    'RamseyNumbers.ramsey_number_three_three':'Ramsey number R(3, 3)',
    'RamseyNumbers.ramsey_number_three_four':'Ramsey number R(3, 4)',
    'RamseyNumbers.ramsey_number_five_five_upper_bound':'Upper bound on R(5, 5)',
    'Erdos508.HadwigerNelsonAtLeastFive':'Hadwiger–Nelson lower bound',
    'Erdos508.HadwigerNelsonProblem':'Hadwiger–Nelson problem',
    'Borsuk.borsuk_conjecture.four':'Borsuk’s conjecture in ℝ⁴',
    'Borsuk.borsuk_conjecture.four.eight_parts':'Borsuk in ℝ⁴ · Eight parts',
    'Borsuk.borsuk_conjecture.four.nine_parts':'Borsuk in ℝ⁴ · Nine parts',
    'Erdos3.erdos_3.variants.green_tao':'Green–Tao theorem',
    'oeis-a045917':'Goldbach partitions · A045917',
    'oeis-a068307':'Three-prime sums · A068307',
    'oeis-a006370':'Collatz map · A006370',
    'oeis-a112695':'Collatz steps · A112695',
    'oeis-a087970':'Orbit maxima · A087970',
    'oeis-a006512':'Larger twin primes · A006512',
    'oeis-a113593':'Prime progressions · A113593'
  }));
  const guides = new Map();
  const ids = [];
  const milestones = [];
  const title = id => guides.get(id)?.title || labels.get(id) || id;
  let current, edges, selected, scope = 'current';
  const picker = byId('problem');
  const filter = byId('relation');
  const nodes = byId('nodes');
  const lines = byId('lines');
  const find = byId('find');
  const cap = text => text.charAt(0).toUpperCase() + text.slice(1);

  // Group reciprocal annotations without deleting either author's explanation.
  // Keep different relations between identical endpoints as separate edges.
  const inverse = new Map([
    ['implies','implied by'], ['uses background','background for'],
    ['generalizes','special case of'], ['uses lemma','lemma for'],
    ['uses technique','technique used by'], ['uses subproblem','subproblem of'],
    ['variant of','has variant'], ['partial result','has partial result'],
    ['refined by','refines'], ['lower bound for','has lower bound']
  ].flatMap(([a, b]) => [[a,b],[b,a]]));
  for (const type of ['compares with','shares method','same question','equivalent to','counts witnesses']) {
    inverse.set(type, type);
  }
  function connections(id) {
    const list = (guides.get(id).related || []).map(r => ({...r, notes:[{from:id, ...r}]}));
    for (const [from, guide] of guides) {
      for (const r of guide.related || []) {
        if (r.id !== id) continue;
        const type = inverse.get(r.type) || 'linked from';
        const pair = list.find(edge => edge.id === from && edge.type === type);
        if (pair) pair.notes.push({from, ...r});
        else list.push({id:from, type, notes:[{from, ...r}]});
      }
    }
    return list;
  }
  const implication = type => type === 'implies' || type === 'implied by';
  function category(type) {
    if (implication(type) || type === 'equivalent to') return 'logic';
    if (/method|background|lemma|technique|subproblem/.test(type)) return 'method';
    if (/count|measure|enumerat|iterates/.test(type)) return 'measure';
    return 'context';
  }

  // Route paths through the actual laid-out nodes. Labels remain HTML buttons
  // and can wrap at any zoom without depending on canvas or SVG text metrics.
  function draw() {
    const root = nodes.firstElementChild;
    if (!root || !nodes.offsetWidth) return;
    const box = lines.getBoundingClientRect();
    const r = root.getBoundingClientRect();
    const mobile = getComputedStyle(nodes).getPropertyValue('--stacked').trim() === '1';
    const x = mobile ? r.left - box.left + 14 : r.right - box.left;
    const y = mobile ? r.bottom - box.top : r.top - box.top + r.height / 2;
    const paths = [];
    const branches = [...nodes.querySelectorAll('.branch')];
    const bend = Math.max(18, Math.min(...branches.map(b =>
      b.firstElementChild.getBoundingClientRect().left - box.left - x - 4)));
    for (const b of branches) {
      const target = (mobile ? b : b.lastElementChild).getBoundingClientRect();
      const end = target.left - box.left;
      const mid = target.top - box.top + target.height / 2;
      const route = mobile
        ? ['M',x,y,'V',mid-12,'Q',x,mid,x+12,mid,'H',end]
        : ['M',x,y,'C',x+bend*.52,y,x+bend*.24,mid,x+bend,mid,'H',end];
      const g = vector('g', {'class': b.dataset.tone + (b.getAttribute('aria-pressed') === 'true' ? ' active' : '')});
      g.append(vector('path', {d:route.join(' '), fill:'none'}));
      if (implication(b.dataset.type)) {
        const tip = b.dataset.type === 'implies' ? end - 1 : end - 12;
        const back = b.dataset.type === 'implies' ? end - 9 : end - 4;
        g.append(vector('path', {d:['M',back,mid-4,'L',tip,mid,back,mid+4].join(' '), fill:'none'}));
      } else {
        g.append(vector('circle', {cx:end-3, cy:mid, r:2.75}));
      }
      paths.push(g);
    }
    lines.replaceChildren(...paths);
  }
  function mapButton(id, edge) {
    const b = make('button', edge ? 'branch' : 'root');
    b.title = id;
    b.setAttribute('aria-controls','detail');
    b.setAttribute('aria-pressed', String(selected === edge));
    if (edge) {
      b.dataset.type = edge.type;
      b.dataset.tone = category(edge.type);
      b.classList.add(b.dataset.tone);
      b.append(make('span','verb',edge.type), make('span','name',title(id)));
      b.setAttribute('aria-label', [title(current), edge.type, title(id)].join(' · '));
    } else {
      b.append(make('span','eyeline','In focus'), make('span','name',title(id)));
    }
    b.onclick = () => inspect(edge, b);
    return b;
  }
  function renderMap() {
    const shown = edges.filter(e => !filter.value || e.type === filter.value);
    byId('link-count').textContent = filter.value ? shown.length + ' of ' + edges.length : edges.length;
    const root = mapButton(current, null);
    root.style.gridRow = '1 / span ' + Math.max(1, shown.length);
    nodes.replaceChildren(root, ...shown.map(e => mapButton(e.id, e)));
    if (!shown.length) nodes.append(make('p','small','No connections are recorded in this guide.'));
    draw();
  }
  nodes.onkeydown = event => {
    const buttons = [...nodes.querySelectorAll('button')];
    const i = buttons.indexOf(event.target);
    const n = buttons.length;
    const move = {ArrowRight:(i+1)%n, ArrowLeft:(i+n-1)%n, ArrowDown:(i+1)%n,
      ArrowUp:(i+n-1)%n, Home:0, End:n-1, Escape:0};
    if (i < 0 || !Object.hasOwn(move,event.key) || event.altKey || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    const target = buttons[move[event.key]];
    target.focus();
    target.click();
  };
  new ResizeObserver(draw).observe(byId('map'));
  document.fonts.ready.then(draw);

  function jump(id, label, cls = '') {
    const anchor = link(atlasURL(id), label, cls, 'arrow');
    anchor.onclick = e => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      changeProblem(id);
      picker.focus({preventScroll:true});
      byId('content').scrollIntoView({block:'start'});
    };
    return anchor;
  }
  function updateDetail() {
    const id = selected?.id || current;
    const guide = guides.get(id);
    const detail = byId('detail');
    byId('view-label').textContent = selected ? cap(selected.type) : 'Problem statement';
    detail.replaceChildren(make('h2', '', title(id)));
    if (selected) {
      const [note, ...others] = selected.notes;
      if (selected.type === 'linked from') detail.append(make('p','eyeline',cap(note.type)));
      detail.append(prose(note.note, 'annotation'));
      for (const other of others) {
        if (other.note === note.note) continue;
        const extra = make('details');
        extra.append(make('summary','','View reciprocal note'), prose(other.note));
        detail.append(extra);
      }
    }
    if (guide) {
      detail.append(prose(guide.statement,'question'));
      if (!selected) {
        const credit = make('p','origin',guide.proposer);
        if (guide.year) credit.append(make('span','',guide.year));
        detail.append(credit);
      }
    } else {
      detail.append(make('code','record-id',id));
    }
    const actions = make('div','detail-actions');
    if (selected && guide) actions.append(jump(id, 'Explore in atlas','btn primary'));
    actions.append(link(record(id), 'Full record', selected && guide ? 'text-link' : 'btn primary','external'));
    if (selected && guide) {
      const compare = make('button', 'link', 'Compare histories');
      compare.append(icon('south'));
      compare.onclick = () => {
        find.value = '';
        setScope('pair');
        byId('history').focus({preventScroll:true});
        byId('history').scrollIntoView({block:'start'});
      };
      actions.append(compare);
    }
    if (selected && !guide) {
      const back = make('button','link','Back to statement');
      back.onclick = () => {
        const root = nodes.firstElementChild;
        root.focus();
        root.click();
      };
      actions.append(back);
    }
    detail.append(actions);
  }
  function inspect(edge, button) {
    selected = edge;
    for (const b of nodes.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === button));
    setScope(scope);
    updateDetail();
    draw();
    // On stacked layouts keep the selected button and explanation in view.
    const info = byId('detail').getBoundingClientRect();
    if (info.top > innerHeight - 95) {
      button.scrollIntoView({block:'start'});
    }
  }
  filter.onchange = () => {
    selected = filter.value ? edges.find(e => e.type === filter.value) : null;
    setScope(scope);
    renderMap();
    updateDetail();
  };

  function context() {
    const g = guides.get(current);
    const aside = byId('context');
    const heading = make('h3','',title(current));
    heading.id = 'context-title';
    aside.replaceChildren(make('span','eyeline','In focus'),heading);
    for (const [field, label] of [['significance','Why it matters'],['progress','Progress'],
      ['difficulty','Difficulty'],['remaining','What remains']]) {
      if (g[field]) aside.append(make('h4','',label), prose(g[field]));
    }
    aside.append(link(record(current),'Open full record','text-link','external'));
  }

  // Preserve ranges and undated entries verbatim. Order ranges by first year.
  function dateKey(date) {
    const match = String(date).match(/^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?/);
    if (!match) return null;
    return Number(match[1] + (match[2] || '00') + (match[3] || '00'));
  }
  function dateLabel(value, month='short') {
    if (!/^\d{4}-\d{2}$/.test(value)) return value;
    const date = new Date(value + '-01T00:00:00Z');
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString('en-US',{month,year:'numeric',timeZone:'UTC'});
  }
  function eventItem(entry) {
    const li = make('li');
    const dated = /^\d{4}(-\d{2}(-\d{2})?)?$/.test(entry.date);
    const date = make(dated ? 'time' : 'span',entry.key === null ? 'when undated' : 'when',dateLabel(entry.date));
    if (dated) date.dateTime = entry.date;
    const body = make('div','event-body');
    if (scope !== 'current') body.append(jump(entry.problem, title(entry.problem),'event-guide'));
    body.append(make('h3','',entry.title), prose(entry.detail));
    const credit = make('div','credit');
    credit.append(make('span','',entry.credit));
    let url;
    try { url = new URL(entry.url); } catch {}
    if (url && (url.protocol === 'https:' || url.protocol === 'http:')) {
      const a = link(url.href, url.hostname.replace(/^www\./,''), 'citation', 'external');
      a.setAttribute('aria-label', 'Source for ' + entry.title + ' at ' + url.hostname);
      a.rel = 'noreferrer noopener';
      a.target = '_blank';
      credit.append(a);
    }
    body.append(credit);
    li.append(date, body);
    return li;
  }
  const normalize = v => v.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'')
    .replace(/[^\p{L}\p{N}]+/gu,' ').trim();

  function renderHistory() {
    const canPair = selected && guides.has(selected.id);
    if (!canPair && scope === 'pair') scope = 'current';
    byId('compare').hidden = !canPair;
    byId('compare').setAttribute('aria-pressed', String(scope === 'pair'));
    byId('current-only').setAttribute('aria-pressed', String(scope === 'current'));
    byId('all-problems').setAttribute('aria-pressed', String(scope === 'all'));
    const terms = normalize(find.value).split(' ');
    const sign = byId('order').value === 'old' ? 1 : -1;
    const rows = milestones.filter(m => (scope === 'all' || m.problem === current ||
      (scope === 'pair' && m.problem === selected.id)) && terms.every(t => m.search.includes(t)));
    rows.sort((a,b) => {
      if (a.key === null || b.key === null) return Number(a.key === null) - Number(b.key === null);
      return sign * (a.key - b.key);
    });
    const count = new Set(rows.map(m => m.problem)).size;
    const description = scope === 'all' ? count + (count === 1 ? ' problem' : ' problems')
      : scope === 'pair' ? title(current) + ' and ' + title(selected.id) : title(current);
    const undated = rows.filter(m => m.key === null).length;
    const suffix = undated && undated < rows.length ? ' · Undated entries last' : '';
    byId('result').textContent = rows.length + (rows.length === 1 ? ' event' : ' events') + ' · ' + description + suffix;
    byId('events').replaceChildren(...rows.map(eventItem));
    byId('no-events').hidden = rows.length > 0;
  }
  function setScope(value) {
    scope = value;
    renderHistory();
    history.replaceState(null, '', atlasURL(current, selected, scope) + location.hash);
  }
  byId('current-only').onclick = () => setScope('current');
  byId('compare').onclick = () => setScope('pair');
  byId('all-problems').onclick = () => setScope('all');
  byId('order').onchange = renderHistory;
  find.oninput = renderHistory;
  byId('reset').onclick = () => {
    find.value = '';
    setScope('all');
    find.focus();
  };

  function route() {
    const query = new URLSearchParams(location.search);
    const requested = query.get('problem');
    scope = ['all','pair'].includes(query.get('view')) ? query.get('view') : 'current';
    const notice = byId('notice');
    notice.hidden = true;
    current = requested || ids[0];
    let related = query.get('related');
    if (!guides.has(current)) {
      const owner = ids.find(id => guides.get(id).related?.some(r => r.id === requested));
      current = owner || ids[0];
      related = owner ? requested : null;
      notice.replaceChildren('This record has no guide of its own. Showing ' + title(current) +
        (owner ? ', which links to it. ' : ' instead. '), link(record(requested),'Look up the requested ID'));
      notice.hidden = false;
    }
    picker.value = current;
    byId('contribute').href = 'submit.html?problem=' + encodeURIComponent(current);
    document.title = title(current) + ' · Research histories · Finish Math Responsibly';
    edges = connections(current);
    selected = edges.find(e => e.id === related && (!query.has('relation') || e.type === query.get('relation'))) || null;
    const types = [...new Set(edges.map(e => e.type))].sort();
    filter.replaceChildren(new Option('All relationships',''), ...types.map(t => new Option(cap(t),t)));
    filter.disabled = !types.length;
    renderMap();
    updateDetail();
    context();
    renderHistory();
  }
  function changeProblem(id) {
    history.pushState(null, '', atlasURL(id));
    find.value = '';
    route();
  }
  picker.onchange = () => changeProblem(picker.value);
  byId('prev').onclick = () => changeProblem(ids[(ids.indexOf(current)+ids.length-1)%ids.length]);
  byId('next').onclick = () => changeProblem(ids[(ids.indexOf(current)+1)%ids.length]);

  let toastTimer;
  byId('copy').onclick = async () => {
    const url = new URL(atlasURL(current,selected,scope), location.href).href;
    try {
      await navigator.clipboard.writeText(url);
      byId('toast').textContent = 'Link copied';
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { byId('toast').textContent = ''; },2500);
    } catch {
      window.prompt('Copy this atlas link',url);
    }
  };

  async function start() {
    const response = await fetch('dossiers.json',{credentials:'omit', referrerPolicy:'no-referrer',
      signal:AbortSignal.timeout(30000)});
    if (!response.ok) throw new Error('Guide request failed');
    const data = await response.json();
    for (const [id,g] of Object.entries(data)) {
      if (!g || typeof g.statement !== 'string') continue;
      guides.set(id,g);
      ids.push(id);
      for (const e of g.timeline || []) {
        const search = normalize([title(id),id,e.date,dateLabel(e.date,'long'),e.title,e.detail,e.credit,e.url].join(' '));
        milestones.push({...e,problem:id,key:dateKey(e.date),search});
      }
    }
    if (!ids.length) throw new Error('Missing guides');
    const initial = ids[0];
    ids.sort((a,b) => title(a).localeCompare(title(b),'en'));
    picker.replaceChildren(...ids.map(id => new Option(title(id),id)));
    byId('load').hidden = true;
    byId('chooser').hidden = false;
    byId('atlas').hidden = false;
    if (!new URLSearchParams(location.search).has('problem')) {
      history.replaceState(null,'',atlasURL(initial) + location.hash);
    }
    route();
    window.addEventListener('popstate', route);
    if (location.hash === '#history') byId('history').scrollIntoView();
  }
  start().catch(() => {
    byId('chooser').hidden = true;
    byId('atlas').hidden = true;
    const load = byId('load');
    load.hidden = false;
    load.replaceChildren('The research guides could not be loaded. ');
    const retry = make('button','link','Try again');
    retry.onclick = () => location.reload();
    load.append(retry,' or ',link('index.html#index','return to the problem index'),'.');
  });
})();

'use strict';
const byId = id => document.getElementById(id);
const number = n => n.toLocaleString('en-US');
const node = (tag, content, className) => {
  const item = document.createElement(tag);
  if (content !== undefined) item.textContent = content;
  if (className) item.className = className;
  return item;
};
const link = (href, content, cls) => {
  const item = node('a',content,cls);
  item.href = href;
  return item;
};
const norm = text => text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const fieldURL = field => 'index.html#index?' + new URLSearchParams({field});
const recordURL = id => 'index.html#p/' + encodeURIComponent(id);
const localURL = id => '#p/' + encodeURIComponent(id);
const theme = value => {
  document.documentElement.dataset.theme = value;
  byId('theme').textContent = value === 'dark' ? 'Light mode' : 'Dark mode';
};
let initial = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
try {
  const stored = JSON.parse(localStorage.getItem('fmr-theme'));
  if (['dark','light'].includes(stored)) initial = stored;
} catch {}
theme(initial);
byId('theme').onclick = () => {
  theme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  try { localStorage.setItem('fmr-theme', JSON.stringify(document.documentElement.dataset.theme)); } catch {}
};

const names = {
  'ABC.abc':'abc conjecture',
  'ABC.abc.variants.lt_constant_mul':'abc with a constant factor',
  'ABC.abc.variants.quality':'abc in terms of quality',
  'Borsuk.borsuk_conjecture.four':'Borsuk’s conjecture in four dimensions',
  'ComplexityTheory.P_subset_BPP':'P ⊆ BPP',
  'ComplexityTheory.coP_eq_P':'coP = P',
  'Erdos3.erdos_3.variants.green_tao':'Green–Tao theorem',
  'Erdos508.HadwigerNelsonAtLeastFive':'Plane coloring requires at least five colors',
  'Erdos508.HadwigerNelsonProblem':'Hadwiger–Nelson problem',
  'Erdos969.erdos_969.variants.prime_number_theorem':'Prime number theorem',
  'mo-172723':'Near-isometries of the cube',
  'Hadamard.HadamardConjecture':'Hadamard’s conjecture',
  'GoldbachConjecture.goldbach':'Goldbach’s conjecture',
  'TernaryGoldbachConjecture.ternaryGoldbach':'Ternary Goldbach theorem',
  'RamseyNumbers.ramsey_number_five_five':'Ramsey number R(5,5)',
  'RamseyNumbers.ramsey_number_five_five_upper_bound':'Upper bound for R(5,5)',
  'RamseyNumbers.ramsey_number_three_three':'Ramsey number R(3,3)',
  'RamseyNumbers.ramsey_number_three_four':'Ramsey number R(3,4)',
  'RamseyNumbers.ramsey_number_four_five':'Ramsey number R(4,5)',
  'oeis-a045917':'Goldbach pair counts · A045917',
  'oeis-a068307':'Three-prime sums · A068307',
  'oeis-a006370':'Collatz map · A006370',
  'oeis-a087970':'Collatz orbit maxima · A087970',
  'oeis-a112695':'Steps to the Collatz cycle · A112695'
};
async function load(url, raw=false) {
  const r = await fetch(url);
  if (!r.ok) throw Error('Could not load ' + url);
  return raw ? r.arrayBuffer() : r.json();
}
async function readData() {
  const [manifest,bytes,guides] = await Promise.all([
    load('manifest.json'),load('catalog.json.gz',true),load('dossiers.json')
  ]);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  const hash = [...digest].map(v => v.toString(16).padStart(2,'0')).join('');
  if (hash !== manifest.sha256) throw Error('Snapshot fingerprint mismatch');
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const {meta,columns,rows} = await new Response(stream).json();
  if (meta.revision !== manifest.revision || rows.length !== manifest.total) throw Error('Invalid catalog edition');
  const positions = Object.fromEntries(columns.map((name,i) => [name,i]));
  const edges = Object.entries(guides).flatMap(([source,guide]) => guide.related.map(r => ({source,...r})));
  const wanted = new Set([...Object.keys(guides),...edges.map(e => e.id)]);
  const records = new Map(), fields = new Map();
  for (const row of rows) {
    const id = row[positions.id], subjects = row[positions.fields];
    for (const field of new Set(subjects)) fields.set(field,(fields.get(field)||0)+1);
    if (!wanted.has(id)) continue;
    const title = row[positions.title], label = names[id] || title;
    const guide = guides[id];
    const index = norm([id,label,title,...subjects,...row[positions.authors],guide?.proposer,
      guide?.timeline.map(e => e.credit).join(' ')].join(' '));
    records.set(id,{id,label,subjects,index,guide});
  }
  return {manifest,fields,records,edges:edges.filter(e => records.has(e.id) && records.has(e.source))};
}
function draw() {
  const svg = byId('paths');
  svg.replaceChildren();
  const area = svg.getBoundingClientRect();
  if (!area.width) return;
  const center = byId('center').getBoundingClientRect();
  const x = center.right-area.left, y = center.top-area.top+center.height/2;
  for (const item of byId('neighbors').children) {
    const box = item.getBoundingClientRect();
    const end = box.left-area.left, bottom = box.top-area.top+box.height/2;
    const mid = (x+end)/2;
    const path = document.createElementNS(svg.namespaceURI,'path');
    path.setAttribute('d','M'+x+' '+y+' C'+mid+' '+y+' '+mid+' '+bottom+' '+end+' '+bottom);
    const dot = document.createElementNS(svg.namespaceURI,'circle');
    dot.setAttribute('cx',end); dot.setAttribute('cy',bottom); dot.setAttribute('r','3');
    svg.append(path,dot);
  }
}
function start({manifest,fields,records,edges}) {
  byId('status').hidden = true;
  byId('explorer').hidden = false;
  const chooser = byId('choose'), find = byId('find'), topic = byId('topic');
  const items = [...records.values()].sort((a,b) => a.label.localeCompare(b.label,'en'));
  for (const r of items) chooser.add(new Option(r.label,r.id));
  byId('totals').textContent = number(items.length)+' problems · '+number(edges.length)+' directed links';
  byId('snapshot').textContent = 'Bundled catalog · '+manifest.synced.slice(0,10)+' · '+number(manifest.total)+' records. A problem can appear under several subjects.';
  function topics() {
    const q = norm(topic.value);
    const matches = [...fields].filter(([f]) => norm(f).includes(q)).sort(([a],[b]) => a.localeCompare(b,'en'));
    byId('subject-count').textContent = matches.length ? matches.length+' of '+fields.size+' subjects. Select one to open its problems.' : 'No matching subjects. Try a shorter name.';
    byId('topics').replaceChildren(...matches.map(([field,n]) => {
      const row = node('li'), a = link(fieldURL(field),field);
      a.append(node('span',number(n))); row.append(a);
      return row;
    }));
  }
  function search() {
    const q = norm(find.value).replace(/\bvs\b|\bversus\b/g,' ').split(/\s+/).filter(Boolean);
    const hits = q.length ? items.filter(r => q.every(term => r.index.includes(term))) : [];
    byId('results').textContent = !q.length ? '' : hits.length ? hits.length+' matching '+(hits.length===1?'problem':'problems') : 'No connected problems found. Search the full catalog instead.';
    byId('matches').replaceChildren(...hits.map(r => link(localURL(r.id),r.label)));
    if (q.length) byId('matches').append(link('index.html#index?'+new URLSearchParams({q:find.value}),'Search all records →'));
  }
  function render(moveFocus=false) {
    if (chooser.dataset.ready && location.hash && !location.hash.startsWith('#p/')) return;
    let id;
    try { if (location.hash.startsWith('#p/')) id = decodeURIComponent(location.hash.slice(3)); } catch {}
    const r = records.get(id) || records.get('GoldbachConjecture.goldbach') || items[0];
    document.title = r.label + ' · Problem atlas · Finish Math Responsibly';
    chooser.value = r.id;
    chooser.dataset.ready = 'yes';
    const hub = byId('center'), heading = node('h3',r.label);
    heading.tabIndex = -1;
    const group = node('small');
    for (const subject of r.subjects) {
      if (group.childNodes.length) group.append(' · ');
      group.append(link(fieldURL(subject),subject));
    }
    hub.replaceChildren(group,heading,node('p',r.guide?.progress || 'Follow the incoming links to see which research guides refer to this record.'),link(recordURL(r.id),'Open problem →','btn primary'));
    if (r.guide) {
      const url = 'history.html?' + new URLSearchParams({problem:r.id}) + '#history';
      hub.append(link(url,'Research history →','history-link'));
    }
    const neighbors = byId('neighbors');
    neighbors.replaceChildren();
    const cards = new Map();
    for (const edge of edges.filter(e => e.source===r.id || e.id===r.id).sort((a,b) => Number(b.source===r.id)-Number(a.source===r.id))) {
      const outgoing = edge.source === r.id, other = records.get(outgoing ? edge.id : edge.source);
      const direction = outgoing ? 'Outgoing → ' : 'Incoming ← ';
      if (cards.has(other.id)) {
        const more = node('details');
        more.append(node('summary',direction+edge.type),node('p',edge.note));
        cards.get(other.id).append(more);
        continue;
      }
      const row = node('li');
      const title = link(localURL(other.id),other.label);
      title.setAttribute('aria-label',other.label+' · explore connections');
      row.append(node('span',direction+edge.type,'relation'),title,node('p',edge.note));
      neighbors.append(row);
      cards.set(other.id,row);
    }
    if (moveFocus) {
      find.value = ''; search();
      heading.focus({preventScroll:true});
      heading.scrollIntoView({block:'center'});
    }
    draw();
  }
  topics(); render();
  if (location.hash === '#subjects') {
    byId('subjects').focus({preventScroll:true});
    byId('subjects').scrollIntoView();
  }
  if (location.hash === '#find') find.focus();
  topic.oninput = topics;
  find.oninput = search;
  function bindSearch(input, list) {
    input.onkeydown = event => {
      if (event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
      const first = list.querySelector('a');
      if (event.key === 'Enter' && input.value.trim() && first) {
        event.preventDefault();
        first.click();
      } else if (event.key === 'ArrowDown' && first) {
        event.preventDefault();
        first.focus();
      }
    };
    list.onkeydown = event => {
      if (event.key === 'Escape') input.focus();
    };
  }
  bindSearch(find,byId('matches'));
  bindSearch(topic,byId('topics'));
  byId('show').onclick = () => {
    const next = localURL(chooser.value);
    if (next === location.hash) render(true);
    else location.hash = next;
  };
  byId('matches').onclick = event => {
    if (event.target.getAttribute('href') === location.hash && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      event.preventDefault();
      render(true);
    }
  };
  addEventListener('hashchange',() => render(true));
  if (typeof ResizeObserver === 'function') new ResizeObserver(draw).observe(byId('map'));
  else addEventListener('resize',draw);
  document.fonts.ready.then(draw);
}
readData().then(start).catch(error => {
  console.error(error);
  byId('explorer').hidden = true;
  const status = byId('status');
  status.hidden = false;
  status.replaceChildren('The catalog could not be loaded and verified. ',link('atlas.html','Retry'), ' or ',link('index.html#index','browse the problem index'),'.');
});

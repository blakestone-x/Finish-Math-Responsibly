'use strict';
const project = 'https://github.com/blakestone-x/Finish-Math-Responsibly';
const upstream = 'https://github.com/lefttosolve2/open-math-agents';
const $ = id => document.getElementById(id);
const fmt = n => n.toLocaleString('en-US');
const enc = encodeURIComponent;
const norm = text => text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function make(tag, text, cls) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (cls) el.className = cls;
  return el;
}
function external(value) {
  try {
    const url = new URL(value);
    if (!['https:','http:'].includes(url.protocol) || url.username || url.password) return '';
    return url.href;
  } catch { return ''; }
}
function link(url, title, cls) {
  if (!url) return make('span', title);
  const a = make('a', title, cls);
  a.href = url;
  return a;
}
function theme(t) {
  document.documentElement.dataset.theme = t;
  $('theme').textContent = t === 'dark' ? 'Light mode' : 'Dark mode';
}
let initial = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
try {
  const stored = JSON.parse(localStorage.getItem('fmr-theme'));
  if (['light','dark'].includes(stored)) initial = stored;
} catch {}
theme(initial);
$('theme').onclick = () => {
  theme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  try { localStorage.setItem('fmr-theme',JSON.stringify(document.documentElement.dataset.theme)); } catch {}
};

const advice = new Map([
  ['Claim and settlement reports coexist','Check whether the claimed solution covers the same statement as the earlier result. Compare dates, credits and any extra hypotheses.'],
  ['Statement both flagged and approved','Find the objection and identify which statement version was checked. Did the check address the objection?'],
  ['Confirmation overlaps a prior result','Identify the earlier result and its date. Distinguish the original argument from any later formalization or independent proof.'],
  ['Confirmation without a matching proof file','Check the repository revision for a renamed file, a changed identifier or an external proof.'],
  ['Explicit open status conflicts with a result report','Check the dates and scope of both assessments. Verify the reported result against the exact open statement.']
]);
async function get(url, raw = false) {
  const response = await fetch(url, {credentials:'omit',cache:'no-cache',referrerPolicy:'no-referrer',
    redirect:'error',signal:AbortSignal.timeout(30000)});
  if (!response.ok || response.status!==200) throw Error('Catalog request failed');
  return raw ? response.arrayBuffer() : response.json();
}
function enrich(r, revision) {
  // Check the fields used by search and rendering before changing any controls.
  if (typeof r.title!=='string' || ![r.fields,r.authors,r.references,r.conflicts].every(Array.isArray))
    throw Error('Invalid conflict record');
  const rev = r.sourceRevision || revision;
  if (!/^[a-f0-9]{40}$/.test(rev)) throw Error('Invalid source revision');
  const blob = upstream+'/blob/'+rev+'/';
  const assessments = r.evidence.map(([tag,path]) => {
    const parts = path.split('/');
    if (parts.some(part => !part || part === '..' || part === '.')) throw Error('Invalid evidence path');
    return {tag,path,url:blob+parts.map(enc).join('/')};
  });
  return {...r, sourceRevision:rev, assessments,
    proofUrl:r.proof===true ? blob+'proofs/'+enc(r.id)+'.lean' : null,
    recordUrl:'index.html#p/'+enc(r.id)};
}
async function read(base, manifest) {
  if (manifest.schema!==2 || typeof manifest.synced!=='string' || !Number.isFinite(Date.parse(manifest.synced)) ||
      typeof manifest.revision!=='string' || !/^[a-f0-9]{40}$/.test(manifest.revision)) throw Error('Unrecognized edition');
  const bytes = await get(base+'catalog.json.gz',true);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  const fingerprint = [...digest].map(v => v.toString(16).padStart(2,'0')).join('');
  if (fingerprint !== manifest.sha256) throw Error('Fingerprint mismatch');
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const {meta,columns,rows} = await new Response(stream).json();
  if (meta.schema !== manifest.schema || meta.revision !== manifest.revision || meta.synced !== manifest.synced ||
      rows.length !== manifest.total ||
      !['id','evidence','archived','conflicts','source','sourceRevision'].every(key => columns.includes(key))) throw Error('Invalid catalog');
  const conflicts = columns.indexOf('conflicts'), archived = columns.indexOf('archived');
  const cases = rows.filter(row => !row[archived] && row[conflicts].length)
    .map(row => enrich(Object.fromEntries(columns.map((field,i) => [field,row[i]])),manifest.revision));
  if (cases.length !== manifest.conflicts || new Set(cases.map(r => r.id)).size !== cases.length) throw Error('Conflict count mismatch');
  return {manifest,cases};
}
function caseBody(r) {
  const body = make('div',undefined,'case-body');
  const status = ['Catalog label · '+r.status, ...r.fields];
  if (r.date) status.push('Source date · '+r.date);
  body.append(make('p', status.join('   /   ')));
  const sources = make('div',undefined,'tri-links');
  sources.append(link(r.recordUrl,'Problem record'));
  for (const [url,label] of [[r.url,'Original question'],[r.metadataUrl,'Catalog entry'],[r.formal,'Formal statement'],[r.proofUrl,'Proof file']]) {
    if (external(url)) sources.append(link(external(url),label));
  }
  body.append(sources);
  if (r.id === 'mo-172723') {
    const worked = make('p','What does the counterexample actually refute? ');
    worked.append(link(r.recordUrl,'Explore the Hadamard block and run the exact check'));
    body.append(worked);
  }
  if (!r.proofUrl) body.append(make('p', r.proof===false ? 'No matching proof filename at this revision.' : 'Proof file listing unavailable.'));
  body.append(make('h3','Compare the assessments'));
  const signals = make('dl',undefined,'signals');
  for (const item of r.assessments) {
    const box = make('div'), path = make('dd');
    path.append(link(item.url,item.path));
    box.append(make('dt',item.tag),path);
    signals.append(box);
  }
  if (r.assessments.length) body.append(signals);
  const locate = make('p');
  locate.append('Search each file for ',make('code',r.id),'. Source revision ',link(upstream+'/tree/'+r.sourceRevision,r.sourceRevision.slice(0,12)),'.');
  body.append(locate);
  for (const reason of r.conflicts) if (advice.has(reason)) body.append(make('p',advice.get(reason)));
  if (r.references.length) {
    const refs = make('ul');
    for (const url of new Set(r.references)) {
      const safe = external(url), item = make('li');
      const title = safe ? safe.replace(/^https?:\/\//,'') : String(url);
      item.append(link(safe,title)); refs.append(item);
    }
    body.append(make('h3','References in the record'),refs);
  }
  const correction = new URLSearchParams({template:'correction.yml',problem:r.id,
    source:external(r.url)||external(r.formal)||external(r.metadataUrl)||r.assessments[0]?.url||'',
    evidence:'Affected source revision '+r.sourceRevision+'\n'+r.assessments.map(a=>a.tag+' · '+a.url).join('\n')+'\n\nProposed correction and supporting evidence\n'});
  const actions = make('div',undefined,'tri-actions');
  actions.append(link(project+'/issues/new?'+correction,'Draft correction on GitHub','btn primary'),
    link('index.html#review','Review ledger'),
    link(project+'/blob/main/docs/REVIEWS.md','Review procedure'),
    link('triage.html?'+new URLSearchParams({problem:r.id}),'Link to this conflict'));
  body.append(actions);
  return body;
}
function card(r,opened) {
  const detail = make('details'), summary = make('summary'), left = make('span');
  left.append(make('small',r.source+' · '+r.id),make('strong',r.title.replace(/\$([a-zA-Z])\$/g,'$1')));
  summary.append(left,make('span',r.conflicts.join(' · '),'why'));
  detail.append(summary);
  function fill() { if (detail.childElementCount===1) detail.append(caseBody(r)); }
  detail.ontoggle = () => { if (detail.open) fill(); };
  if (opened) { fill(); detail.open=true; }
  return detail;
}
function matching(cases, filters) {
  const terms = norm(filters.query).split(' ').filter(Boolean);
  return cases.filter(r => {
    if (filters.source && r.source !== filters.source) return false;
    if (filters.reason && !r.conflicts.includes(filters.reason)) return false;
    if (filters.proof && String(r.proof ?? 'unknown') !== filters.proof) return false;
    const text = norm([r.id,r.title,r.source,r.status,...r.fields,...r.authors,...r.conflicts,...r.evidence.flat(),...r.references].join(' '));
    return terms.every(t => text.includes(t));
  });
}
function exportJSON(manifest, filters, records) {
  const data = {schema:1,revision:manifest.revision,synced:manifest.synced,catalogSha256:manifest.sha256,
    scope:'Active catalog records with conflicting source assessments',filters,count:records.length,
    notice:project+'/blob/main/NOTICE.md',records};
  const file = new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json'});
  const url = URL.createObjectURL(file);
  const a = link(url,'Download');
  a.download = 'source-conflicts-'+manifest.revision.slice(0,12)+'.json';
  document.body.append(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
let interacted = false;
const controls = ['query','reason','source','proof'];
function install({manifest,cases}) {
  const requested = new URLSearchParams(location.search).get('problem');
  function options(id,values) {
    const control = $(id), old = control.value;
    control.replaceChildren(control.options[0]);
    for (const name of [...new Set(values)].sort()) control.add(new Option(name,name));
    control.value = values.includes(old) ? old : '';
  }
  options('reason',cases.flatMap(r=>r.conflicts));
  options('source',cases.map(r=>r.source));
  const exact = requested && cases.some(r=>r.id===requested);
  if (exact && !interacted) $('query').value = requested;
  function render(openId) {
    const filters = Object.fromEntries(controls.map(key => [key,$(key).value]));
    const list = matching(cases,filters);
    if (openId) list.sort((a,b)=>Number(b.id===openId)-Number(a.id===openId));
    $('count').textContent = fmt(list.length)+' of '+fmt(cases.length)+' active conflicts';
    $('clear').hidden = !Object.values(filters).some(Boolean);
    $('notice').textContent = !list.length ? (cases.length ? 'No records match these filters.' : 'No active source conflicts in this edition.') : '';
    $('queue').replaceChildren(...list.map(r=>card(r,r.id===openId)));
    $('export').onclick = () => exportJSON(manifest,filters,list);
  }
  function change() {
    interacted = true;
    if (location.search) history.replaceState(null,'',location.pathname+location.hash);
    render();
  }
  for (const key of controls) $(key)[key==='query'?'oninput':'onchange'] = change;
  $('query').onkeydown = event => {
    if (event.key==='Enter' && !event.isComposing) $('queue').querySelector('summary')?.focus();
  };
  $('clear').onclick = () => {
    controls.forEach(key=>{$(key).value='';});
    change(); $('query').focus();
  };
  $('snapshot').replaceChildren('Catalog synced '+manifest.synced.slice(0,16).replace('T',' ')+' UTC · Upstream revision ',
    link(upstream+'/tree/'+manifest.revision,manifest.revision.slice(0,12)));
  $('work').hidden = false;
  render(exact ? requested : null);
  if (requested && !exact) $('notice').replaceChildren('This ID has no active conflict in this edition. ',link('index.html#p/'+enc(requested),'Check the problem index'));
}
async function start() {
  const bundled = await get('manifest.json');
  const local = await read('',bundled);
  install(local);
  $('work').addEventListener('click',()=>{interacted=true;});
  $('fresh').textContent='Using the bundled catalog. Checking for a newer edition…';
  try {
    const {base,sha} = await window.FmrContinuity.resolveEdition();
    const latest = await get(base+'manifest.json');
    if (window.FmrContinuity.sameCatalog(bundled,latest)) {
      $('fresh').textContent='The bundled catalog matches the fingerprint at FMR commit '+sha.slice(0,12)+'.';
      return;
    }
    const fresh = await read(base,latest);
    function update() {
      install(fresh);
      $('fresh').textContent='Using the newer GitHub catalog. Its fingerprint matches the manifest at FMR commit '+sha.slice(0,12)+'.';
      $('update').hidden=true;
    }
    if (interacted || $('work').contains(document.activeElement)) {
      $('fresh').textContent='A newer catalog is available at FMR commit '+sha.slice(0,12)+'. Loading it closes expanded records.';
      $('update').hidden=false;
      $('update').onclick=()=>{update(); $('query').focus();};
    } else update();
  } catch {
    $('fresh').textContent='Using the checked bundled catalog. A newer public edition could not be confirmed.';
  }
}
start().catch(error=>{
  console.error(error);
  $('work').hidden=true;
  $('fresh').replaceChildren('Catalog unavailable or fingerprint check failed. ',link('triage.html','Retry'),' or ',link('index.html#coverage','inspect coverage'),'.');
});

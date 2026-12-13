'use strict';
const project = 'https://github.com/blakestone-x/Finish-Math-Responsibly';
const upstream = 'https://github.com/lefttosolve2/open-math-agents';
const baseURL = 'https://raw.githubusercontent.com/blakestone-x/Finish-Math-Responsibly/main/dist/';
const $ = (s, root=document) => root.querySelector(s);
const $$ = (s, root=document) => [...root.querySelectorAll(s)];
const el = (tag, cls='', text='') => {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
};
const num = value => value.toLocaleString('en-US');
const fmt = day => new Date(day).toLocaleDateString('en-US', {month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const normalize = value => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
// Search aliases are navigation hints only. Keep the imported statement and status intact.
function catalogSearch() {
  const prepare = value => normalize(value
    .replace(/\br\s*\(\s*(\d+)\s*,\s*(\d+)\s*\)/gi,' ramsey$1by$2pair ')
    .replace(/\b3\s*([xn])\s*\+\s*1\b/gi,' 3$1plus1 ')
    .replace(/\b(p|np)\s*(?:≠|!=|=|\\neq?\b)\s*(np|conp)\b/gi,' $1 vs $2 ')
    .replace(/\bversus\b/gi,'vs'));
  const aliases = new Map([
    ['ComplexityTheory.P_ne_NP', ['P vs NP', 'P versus NP problem']],
    ['ComplexityTheory.NP_ne_coNP', ['NP vs coNP']],
    ['RamseyNumbers.ramsey_number_three_three', ['R(3,3)']],
    ['RamseyNumbers.ramsey_number_five_five', ['R(5,5)']],
    ['CollatzConjecture.collatz_conjecture', ['3x+1', '3n+1']],
    ['EulerSumOfPowers.eulers_sum_of_powers_conjecture', ['Euler fifth powers', 'Euler sum of powers']]
  ].map(([id, names]) => [id, names.map(prepare)]));
  function index(id, values) {
    return prepare(values.join(' ')) + ' ' + (aliases.get(id) || []).join(' ');
  }
  function query(value) {
    const raw = value.trim().toLowerCase(), key = prepare(value);
    const terms = key.split(' ').filter(Boolean);
    const rank = r => r.id.toLowerCase() === raw ? 3 : aliases.get(r.id)?.includes(key) ? 2 :
      r.title.toLowerCase() === raw || titleOf(r).toLowerCase() === raw ? 1 : 0;
    return {matches:text => terms.every(t => text.includes(t)), compare:(a,b) => rank(b) - rank(a)};
  }
  return {index, query};
}
const search = catalogSearch();
async function get(url, json=true) {
  const response = await fetch(url, {credentials:'omit',cache:'no-cache',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(30000)});
  if (!response.ok) throw new Error('Unable to load '+url);
  return json ? response.json() : response.arrayBuffer();
}
async function readCatalog(base, manifest) {
  const [buffer, ledger, journal] = await Promise.all([
    get(base+'catalog.json.gz',false),get(base+'reviews.json'),get(base+'changes.json',false)
  ]);
  const delta=JSON.parse(new TextDecoder().decode(journal));
  const hash = async raw=> [...new Uint8Array(await crypto.subtle.digest('SHA-256',raw))]
    .map(v=>v.toString(16).padStart(2,'0')).join('');
  if (manifest.sha256 !== await hash(buffer) || (manifest.changesHash && manifest.changesHash !== await hash(journal)) || manifest.revision !== delta.revision) throw new Error('Snapshot mismatch');
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
  const data = await new Response(stream).json();
  if (![1,2].includes(data.meta.schema) || manifest.revision!==data.meta.revision || data.rows.length!==manifest.total) {
    throw new Error('Catalog integrity check failed');
  }
  return {manifest, ledger, delta, data};
}

const icons={
 plus:'M5 12h14M12 5v14',minus:'M5 12h14',close:'m6 6 12 12M6 18 18 6',
 moon:'M20.8 14.1A9 9 0 0 1 9.9 3.2 9.1 9.1 0 1 0 20.8 14Z',
 sun:'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5M19 5l-1.5 1.5M5 19l1.5-1.5M19 19l-1.5-1.5M17 12a5 5 0 1 0-10 0 5 5 0 0 0 10 0Z',
 bookmark:'M5 5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16l-7-5-7 5Z',
 book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1ZM12 6v14',
 github:'M9 22v-3.5c0-1 .1-1.6.5-2C6 16 3.8 14.8 3.8 10.6c0-1.2.5-2.4 1.4-3.4C4.8 6 4.8 5 5.3 4c0 0 1.1-.3 3.6 1a12 12 0 0 1 6.2 0c2.5-1.3 3.6-1 3.6-1 .5 1 .5 2 .1 3.2.9 1 1.4 2.2 1.4 3.4 0 4.2-2.2 5.4-5.7 5.9.5.5.6 1.2.6 2V22M9 19c-4 1-4-2-6-2',
 search:'M17 17l5 5M19 10.8a8.2 8.2 0 1 1-16.4 0 8.2 8.2 0 0 1 16.4 0Z',
 filter:'M3 7h4m4 0h10M3 17h10m4 0h4M7 4v6h4V4ZM13 14v6h4v-6Z',
 down:'m6 9 6 6 6-6',circle:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
 check:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 12l3 3 5-6',
 clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
 alert:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v6m0 3v.2',
 copy:'M9 9h12v12H9ZM15 6V3H3v12h3',file:'M5 3h10l4 4v14H5ZM14 3v6h5M9 13h6M9 17h6',
 layers:'m2 7 10-5 10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5',
 download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',people:'M9 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 21v-2q0-4 7-4t7 4v2M16 4q6 4 0 8m2 3q4 1 4 6'
};
const icon=k=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[k]||icons.circle}"/></svg>`;
const esc=s=>String(s??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
const enc=encodeURIComponent;
function tex(s) {
  return String(s??'').split(/(\$[^$\n]+\$)/).map((v,i)=>{
    if(i%2===0) return esc(v);
    try{return katex.renderToString(v.slice(1,-1),{output:'mathml',strict:'error',trust:false,maxExpand:300,maxSize:6});}
    catch{return esc(v);}
  }).join('');
}
const href=(url,label,cls='')=>/^(https?:\/\/|#)/.test(url)?`<a class="${cls}" href="${esc(url)}" rel="noreferrer">${esc(label)}</a>`:esc(label);
const urlFor=id=>'#p/'+enc(id), doc=path=>project+'/blob/main/'+path;
// Display labels never replace source metadata in downloads or identifiers.
const guideTitles={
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
const titleOf=r=>Object.hasOwn(guideTitles,r.id)?guideTitles[r.id]:r.title;
const correctedLinks={
  'GoldbachConjecture.goldbach':'https://arxiv.org/abs/1312.7748v1',
  'TernaryGoldbachConjecture.ternaryGoldbach':'https://arxiv.org/abs/1312.7748v1',
  'LegendreConjecture.legendre_conjecture':'https://en.wikipedia.org/wiki/Legendre%27s_conjecture',
  'LegendreConjecture.legendre_conjecture.ferreira_large_n':'https://arxiv.org/abs/2307.08725'
};
const sourceMismatch=r=>Object.hasOwn(correctedLinks,r.id)&&r.url==='https://en.wikipedia.org/wiki/Landau%27s_problems#Twin_prime_conjecture';
const referenceFor=r=>sourceMismatch(r)?correctedLinks[r.id]:r.url||r.formal||r.metadataUrl;
const issue=(type,r,claim)=>project+'/issues/new?'+new URLSearchParams({template:type+'.yml',...(r?{problem:r.id,source:referenceFor(r)}:{}),...(claim?{claim}:{} )});
const statuses={
 open:['Listed open','circle','The upstream record is labeled open. Check recent literature before treating it as a research opportunity.'],
 reported:['Reported solved','check','The upstream review reports a solution. Its scope, novelty and proof have not received local approval.'],
 known:['Known result','book','The source lists an existing result or records a resolution elsewhere. Check the cited evidence for scope.'],
 pending:['Needs review','clock','A proof file or check is recorded, but the available evidence does not establish a final outcome.'],
 claimed:['Claimed','clock','A solution has been announced. Its validity remains unsettled.'],
 flagged:['Flagged','alert','A statement or its correspondence with the original has been challenged. Inspect the objection before using this target.'],
 unassessed:['Unassessed','minus','The index has insufficient evidence to classify the question. It may already have an answer.'],
 exercise:['Exercise','book','This is a learning exercise or test target. It does not represent an unsolved research problem.'],
 archived:['Archived','file','No longer in the active source list. The last available record is preserved.']
};
const badge=s=>`<span class="badge ${s}" title="${esc(statuses[s][2])}">${icon(statuses[s][1])}${statuses[s][0]}</span>`;
const stateOf=r=>r.archived?'archived':r.status;
const main=$('main'), modal=$('#modal');
let manifest,ledger,delta,dossiers,events,walk,collections,records,byId,fields,sources,lookup,activeBase='',current,filterTimer,toastTimer,walkAt=0;
const storeGet=(key,fallback)=>{try{return JSON.parse(localStorage.getItem('fmr-'+key))??fallback;}catch{return fallback;}};
function remember(key,v){try{localStorage.setItem('fmr-'+key,JSON.stringify(v));}catch{toast('Browser storage is unavailable. Changes are temporary.');}}
const previousSaved=storeGet('saved',[]);
const saved=new Set(Array.isArray(previousSaved)?previousSaved:[]);
function theme(t) {
  document.documentElement.dataset.theme=t;
  $('#theme').innerHTML=icon(t==='dark'?'sun':'moon');
  $('#theme').setAttribute('aria-label',t==='dark'?'Use light mode':'Use dark mode');
  drawKnot($('canvas'));
}
theme(storeGet('theme',matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light'));
$('#theme').onclick=()=>{const t=document.documentElement.dataset.theme==='dark'?'light':'dark';theme(t);remember('theme',t);};
$$('[data-icon]').forEach(e=>e.innerHTML=icon(e.dataset.icon));
function toast(s){clearTimeout(toastTimer);$('#toast').textContent=s;toastTimer=setTimeout(()=>$('#toast').textContent='',3000);}
function showDialog(title,html){
  $('#dialogbody').innerHTML=`<div class="row"><h2 id="dlgtitle">${esc(title)}</h2><button class="icon" id="dismiss" aria-label="Close">${icon('close')}</button></div>${html}`;
  $('#dismiss').onclick=()=>modal.close();
  modal.showModal();
}
modal.addEventListener('click',e=>{if(e.target===modal||e.target.closest('a'))modal.close();});
function contribute(r=current) {
  const choices=[
    ['proof','file','Open a result issue','Proofs, counterexamples, formalizations and partial results'],
    ['research','people','Share research in progress','Approaches, obstacles and collaboration requests'],
    ['review','check','Post an independent review','Check the exact statement, prior work or argument'],
    ['correction','alert','Challenge a result','Report an error or correct attribution'],
    ['new-problem','plus','Propose a problem','Add a source and explain what remains unresolved']
  ];
  showDialog('Contribute',`<p>${r?'For '+esc(r.title)+'. ':''}Submissions use public GitHub issues. A GitHub account is required to post.</p>`+
    `<a class="option" href="submit.html${r?'?problem='+enc(r.id):''}">${icon('file')}<div>Prepare a receipt<span>Hash files and draft an exact submission, review or challenge</span></div></a>`+
    choices.map(([type,i,t,desc])=>`<a class="option" href="${esc(issue(type,type==='new-problem'?null:r))}">${icon(i)}<div>${t}<span>${desc}</span></div></a>`).join('')+
    `<p class="small">Read the ${href(doc('CONTRIBUTING.md'),'contribution guide')} before sharing. Keep sensitive information private.</p>`);
}
$('#contribute').onclick=()=>contribute();
function saveButton(id) {
  const on=saved.has(id);
  return `<button class="icon ${on?'active':''}" data-save="${esc(id)}" aria-pressed="${on}" aria-label="${on?'Remove from saved':'Save problem'}" title="${on?'Remove from saved':'Save problem'}">${icon('bookmark')}</button>`;
}
function download(value,name) {
  const a=el('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));
  a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
const asOptions=(list,value)=>list.map(i=>`<option value="${esc(i[0])}" ${i[0]===value?'selected':''}>${esc(i[1])}</option>`).join('');
const select=(name,label,list,value)=>`<span class="select"><select name="${name}" aria-label="${label}">${asOptions(list,value)}</select>${icon('down')}</span>`;
const featureIds=['GoldbachConjecture.goldbach','ComplexityTheory.P_ne_NP','TernaryGoldbachConjecture.ternaryGoldbach','CollatzConjecture.collatz_conjecture','ABC.abc','mo-172723','Erdos969.erdos_969.variants.prime_number_theorem','TwinPrimes.twin_primes'];
const priority=id=>{let i=featureIds.indexOf(id);return i>=0?i:(Object.hasOwn(dossiers,id)?featureIds.length:featureIds.length+1);};
const activityByProblem=new Map(), closures=new Map();
function indexRecord(r,notes,target=lookup,attribution) {
  const d=dossiers[r.id];
  target.set(r.id,search.index(r.id,[r.title,titleOf(r),FmrCredit.names(r.id,attribution),r.id,r.source,...r.fields,...r.authors,
    d?.proposer,d?.statement,d?.progress,d?.timeline.map(t=>t.credit).join(' '),
    notes?.map(e=>e.actor+' '+e.summary).join(' ')]));
}
// Only validated, append-only histories reach this point. Research can change
// without a new catalog, so refresh just the records that have activity.
function indexActivity() {
  activityByProblem.clear();
  closures.clear();
  for(const e of events){
    if(!activityByProblem.has(e.problem))activityByProblem.set(e.problem,[]);
    activityByProblem.get(e.problem).push(e);
    if(e.kind==='close')closures.set(e.parent,e);
  }
  for(const [id,notes] of activityByProblem)indexRecord(byId.get(id),notes);
}
function indexData(data,attribution) {
  // Build the entire search index before replacing a usable edition.
  const ids=new Map(), nextLookup=new Map(), fs=new Set(), ss=new Set();
  const next=data.rows.map(row=>{
    const r=Object.create(null);data.columns.forEach((k,i)=>r[k]=row[i]);
    if(!Array.isArray(r.fields)||!Array.isArray(r.authors)||typeof r.title!=='string'||
       typeof r.source!=='string')throw new Error('Invalid catalog row');
    r.conflicts??=[];r.relations??=[];r.fields.forEach(f=>fs.add(f));ss.add(r.source);
    ids.set(r.id,r);return r;
  });
  next.sort((a,b)=>priority(a.id)-priority(b.id));
  for(const r of next)indexRecord(r,undefined,nextLookup,attribution);
  fields=[...fs].sort();sources=[...ss].sort();
  byId=ids;records=next;lookup=nextLookup;
}
function listed(r,tab){
  if(tab==='saved')return saved.has(r.id);
  if(tab==='verified')return ledger.verified.includes(r.id);
  if(tab==='all')return true;
  if(tab==='review')return ['pending','flagged','claimed'].includes(stateOf(r));
  if(tab==='resolved')return ['known','reported'].includes(stateOf(r));
  if(tab==='dossiers')return Object.hasOwn(dossiers,r.id);
  return stateOf(r)===tab;
}
function recordRow(r){
  return `<div class="gridrow" data-id="${esc(r.id)}"><div><a href="${urlFor(r.id)}" class="title">${tex(titleOf(r))}</a><span class="subid">${esc(r.id)}</span></div>
  <span class="field">${esc(r.fields[0]||'Unclassified')}${r.fields.length>1?' +'+(r.fields.length-1):''}</span>
  <span class="src">${icon(r.source==='OEIS'?'layers':r.source.includes('Prize')||r.source==='Millennium & related'?'file':'book')}${esc(r.source)}</span>
  ${badge(stateOf(r))}${saveButton(r.id)}</div>`;
}
function table(rows,empty='No records match these filters.') {
  return rows.length?`<div class="list"><div class="gridrow head"><span>Problem</span><span>Subject</span><span>Source</span><span>Source status</span><span></span></div>${rows.map(recordRow).join('')}</div>`:
    `<div class="empty"><h3>${esc(empty)}</h3><p>Try a different search or browse the full index.</p><a class="btn" href="#index">View all problems</a></div>`;
}
const parseHash=()=>{const [page,params]=location.hash.slice(1).split('?');return [page||'index',new URLSearchParams(params)];};
const idx=(obj={})=>'#index?'+new URLSearchParams(obj);
function renderIndex(params,page) {
  const tab=page==='saved'?'saved':(params.get('tab')||'all');
  let filters=['field','source','status','evidence'].some(k=>params.get(k));
  const tabs=[['all','All problems'],['open','Listed open'],['review','Needs review'],['resolved','Known & reported'],['dossiers','Research guides'],['saved','Saved']];
  const filterList=[
    ['field','Subject','All subjects',fields.map(f=>[f,f])],
    ['source','Collection','All collections',sources.map(f=>[f,f])],
    ['status','Source status','Any status',Object.entries(statuses).map(([key,[label]])=>[key,label])],
    ['evidence','Evidence','All records',[['proof','Has a proof file'],['formal','Has a formal statement'],['variant','Variant'],['conflicts','Conflicting sources'],['verified','Verified in review snapshot'],['unlinked','Missing source URL'],['local','Local activity']]]
  ];
  main.innerHTML=`<section class="hero ${tab==='saved'?'saved-view':''}"><div><h1>${tab==='saved'?'Saved problems':'Problem index'}</h1><p>${tab==='saved'?'Your reading list stays in this browser. Export it to keep a copy.':'Explore mathematical problems, trace their history, and check the evidence behind each result.'}</p></div><canvas width="1120" height="410" aria-hidden="true"></canvas></section>
   <div class="tabs" aria-label="Problem categories">${tabs.map(([key,label])=>`<button class="${key===tab?'sel':''}" data-tab="${key}" aria-pressed="${key===tab}">${label}<span class="count">${num(records.filter(r=>listed(r,key)).length)}</span></button>`).join('')}</div>
   <div class="query"><label class="search">${icon('search')}<input type="search" aria-label="Search problems" aria-description="Search by title, ID, subject, author, research summary or contributor login." placeholder="Title, ID, subject, author, research note or login" value="${esc(params.get('q'))}" autocomplete="off"><kbd>/</kbd></label>
   <button id="filter" class="${filters?'on':''}" aria-expanded="${filters}" aria-controls="filters">${icon('filter')} Filters</button>
   ${select('sort','Sort problems',[['','Guides first'],['name','Title A–Z'],['updated','Recent evidence'],['id','Problem ID']],params.get('sort'))}</div>
   <div id="filters" class="filters" ${filters?'':'hidden'}>${filterList.map(([name,label,def,choices])=>`<label>${label}${select(name,label,[['',def],...choices],params.get(name))}</label>`).join('')}</div>
   <div id="results"></div>`;
  drawKnot($('canvas'));
  const q=$('input[type=search]'),area=$('#results');
  function redraw(n=1,update=true) {
    const vals=Object.fromEntries($$('select',main).map(e=>[e.name,e.value]));
    const query=search.query(q.value);
    let result=records.filter(r=>listed(r,tab)&&(!vals.field||r.fields.includes(vals.field))&&(!vals.source||r.source===vals.source)&&(!vals.status||stateOf(r)===vals.status)&&
      (!vals.evidence||(!r.archived||vals.status==='archived')&&(vals.evidence==='verified'?ledger.verified.includes(r.id):vals.evidence==='conflicts'?r.conflicts.length:vals.evidence==='unlinked'?!r.url:vals.evidence==='local'?activityByProblem.has(r.id)||ledger.claims.some(e=>e.problem===r.id):r[vals.evidence]))&&query.matches(lookup.get(r.id)));
    if(vals.sort==='name') result.sort((a,b)=>titleOf(a).localeCompare(titleOf(b)));
    if(vals.sort==='updated') result.sort((a,b)=>String(b.date||'').localeCompare(a.date||''));
    if(vals.sort==='id') result.sort((a,b)=>a.id.localeCompare(b.id));
    if(!vals.sort&&q.value.trim()) result.sort(query.compare);
    const max=Math.max(1,Math.ceil(result.length/20));n=Math.min(Math.max(1,parseInt(n,10)||1),max);
    const active=Object.entries(vals).filter(([k,v])=>v&&k!=='sort').length;
    const pars={tab,...vals,q:q.value,page:n===1?'':n};
    if(update)history.replaceState(null,'',idx(Object.fromEntries(Object.entries(pars).filter(([,v])=>v))));
    $('#filter').innerHTML=icon('filter')+' Filters'+(active?' ('+active+')':'');
    area.innerHTML=`<div class="meta"><div class="flex"><span role="status">${num(result.length)} ${result.length===1?'record':'records'}</span>${q.value||active?'<a href="#index">Clear filters</a>':'<span class="extra">·</span><a class="extra" href="#coverage">Snapshot '+fmt(manifest.synced)+'</a>'}</div>
      <div class="flex"><a class="flex" href="#demo">${icon('book')} Guided tour</a><button class="icon" title="Export filtered records" aria-label="Export filtered records" id="export">${icon('download')}</button></div></div>
      <div id="archiveMatches"></div>
      ${table(result.slice(20*(n-1),20*n),tab==='saved'&&!saved.size?'Your reading list is empty.':undefined)}
      ${max>1?`<div class="row pagination"><span class="small">Page ${num(n)} of ${num(max)}</span><div class="flex"><button id="prev" ${n<=1?'disabled':''}>Previous</button><button id="next" ${n>=max?'disabled':''}>Next</button></div></div>`:''}`;
    if(tab==='all'&&q.value.trim()&&!active) FmrMathRelated.search($('#archiveMatches'),q.value);
    $('#export').onclick=()=>download({revision:manifest.revision,license:doc('NOTICE.md'),records:result},'fmr-'+tab+'.json');
    if(max>1)for(const [b,dir] of [['#prev',-1],['#next',1]])$(b).onclick=()=>{redraw(n+dir);$('.query').scrollIntoView();q.focus({preventScroll:true});};
  }
  $('#filter').onclick=()=>{filters=!filters;$('#filters').hidden=!filters;$('#filter').classList.toggle('on',filters);$('#filter').setAttribute('aria-expanded',filters);};
  q.oninput=()=>{clearTimeout(filterTimer);filterTimer=setTimeout(()=>{if(q.isConnected&&['index','content','saved'].includes(parseHash()[0]))redraw();},125);};
  $$('select',main).forEach(s=>s.onchange=()=>redraw());
  $$('[data-tab]').forEach(b=>b.onclick=()=>{
    const args={tab:b.dataset.tab};if(q.value)args.q=q.value;
    for(const name of ['field','source','sort']){const v=$('[name='+name+']').value;if(v)args[name]=v;}
    location.hash=idx(args);
  });
  redraw(params.get('page'),false);
}


const intro=(title,sub='')=>`<section class="intro"><h1>${tex(title)}</h1>${sub?'<p>'+sub+'</p>':''}</section>`;
const block=(title,body)=>`<section class="block"><h2>${esc(title)}</h2>${body}</section>`;
const crumb=(s='')=>`<div class="crumb flex"><a href="#index">Problem index</a><span>/</span><code>${esc(s)}</code></div>`;
const cite=r=>r.authors.length?r.authors.map(a=>href('#person/'+enc(a),a)).join(' · '):'No author metadata supplied';
const entries=items=>`<div class="entries">${items.map(s=>'<div>'+s+'</div>').join('')}</div>`;
const timeline=items=>`<ol class="timeline">${items.map(t=>`<li><time>${esc(t.date)}</time><h3>${tex(t.title)}</h3><p>${tex(t.detail)}</p><div class="small">${href(t.url,t.credit||'Evidence')}</div></li>`).join('')}</ol>`;
const safeHost=url=>{try{return new URL(url).hostname;}catch{return 'Reference';}};
function relations(r) {
  const edges=new Map();
  for(const [type,id,evidence] of r.relations)if(byId.has(id))edges.set(id,{id,type,note:'Curated link in the alias registry.',evidence});
  if(r.parent&&byId.has(r.parent)&&!edges.has(r.parent))edges.set(r.parent,{id:r.parent,type:'variant of',note:'Inferred from the identifier. Check the exact statement before transferring any conclusion.'});
  for(const row of records)if(row.parent===r.id&&row.variant&&!edges.has(row.id))edges.set(row.id,{id:row.id,type:'has variant',note:'Identifier match. A special case can have a different status.'});
  for(const edge of dossiers[r.id]?.related||[])if(byId.has(edge.id))edges.set(edge.id,edge);
  return [...edges.values()].reverse();
}
function graph(r,edges){
  if(!edges.length)return '<p>No documented relationships yet. A shared subject alone does not establish a dependency.</p>';
  const first=edges.slice(0,5), h=first.length*80+8;
  const label=(s,n)=>s.length>n?s.slice(0,n-1)+'…':s;
  const box=(rec,x,y,w,mid)=>`<a href="${urlFor(rec.id)}" class="${mid?'mid':''}" aria-label="${esc(titleOf(rec))}"><title>${esc(titleOf(rec))}</title><rect x="${x}" y="${y-24}" rx="8" width="${w}" height="48"/><text x="${x+w/2}" y="${y+5}" text-anchor="middle">${esc(label(titleOf(rec),mid?19:23))}</text></a>`;
  return `<p>Read each link from this problem on the left. Select a neighbor to explore its own record.</p><div class="tablebox"><svg class="graph" viewBox="0 0 620 ${h}" role="group" aria-label="Related mathematical statements">
    ${first.map((e,i)=>`<line x1="188" y1="${h/2}" x2="398" y2="${i*80+44}"/>`).join('')}
    ${first.map((e,i)=>`<text x="293" y="${(h/2+i*80+44)/2+4}" class="edge" text-anchor="middle">${esc(label(e.type,24))}</text>${box(byId.get(e.id),398,i*80+44,218,false)}`).join('')}
    ${box(r,4,h/2,184,true)}</svg></div>`+
    entries(edges.map(e=>`<b>${esc(e.type)}</b> · ${href(urlFor(e.id),titleOf(byId.get(e.id)))}<p>${tex(e.note)}</p>${e.evidence?href(e.evidence,'Reference'):''}`));
}
function claimCard(c) {
  const link=project+'/issues/'+c.id.split('-')[1];
  return `<span class="badge ${c.status==='verified'?'positive':['challenged','contested'].includes(c.status)?'negative':'amber'}">${esc(c.status.replaceAll('_',' '))}</span> ${href(link,c.id)}<h3>${esc(c.title)}</h3>
    <p>${href('#person/'+enc(c.author),'@'+c.author)} · ${esc(c.kind)} · ${fmt(c.submitted)}</p>
    <p>${esc(c.credits)}</p><p>AI disclosure · ${esc(c.ai)}</p>
    <details><summary>Review evidence and fingerprints</summary>
    <p>${href(c.statement,'Statement')}<br><code>${esc(c.statement_sha256)}</code></p><p>${href(c.artifact,'Artifact')}<br><code>${esc(c.artifact_sha256)}</code></p>
    ${timeline(c.events.map(e=>({date:e.at,title:e.type+' · @'+e.actor,detail:e.notes||'Submission receipt',url:e.url,credit:'Public receipt'})))}</details>
    <div class="flex">${href(urlFor(c.problem),'Problem record')}${href(issue('review',byId.get(c.problem),link),'Review')}${href(issue('correction',byId.get(c.problem),link),'Challenge')}</div>`;
}
function eventCard(e) {
  const close=closures.get(e.url);
  const closed=close && close.actor_id===e.actor_id && close.problem===e.problem;
  const label=e.kind==='request'?(closed?'Request closed by author':'Open request'):e.kind;
  const issueLink=(url,text)=>href(url,text+' #'+url.split('/').pop());
  const links=[issueLink(e.url,'Research issue'),href(urlFor(e.problem),'Problem')];
  if(e.parent)links.push(issueLink(e.parent,'Earlier issue'));
  if(closed)links.push(issueLink(close.url,'Closure issue'));
  if(e.evidence)links.push(href(e.evidence,'Evidence'));
  return `<b>${esc(label)}</b> · ${href('#person/'+enc(e.actor),'@'+e.actor)} · ${fmt(e.at)}<p>${esc(e.summary)}</p><div class="flex small">${links.join('')}</div>`;
}
function recordPage(r) {
  current=r;
  const d=dossiers[r.id],s=stateOf(r),rev=r.sourceRevision||manifest.revision;
  const claims=ledger.claims.filter(c=>c.problem===r.id),activity=activityByProblem.get(r.id)||[];
  const rel=relations(r), upstreamRef='https://lefttosolve.com/p/'+enc(r.id);
  const original=referenceFor(r);
  const references=collections.flatMap(c=>c.records.filter(o=>o.id===r.id).map(o=>({...o,source:c.name})));
  const changes=(delta.history||[]).flatMap(h=>h.changes.filter(([id])=>id===r.id).map(([,from,to])=>({date:h.synced?fmt(h.synced):h.revision.slice(0,8),title:from===to?'Metadata updated':(from||'Added')+' to '+(to||'archived'),detail:'Imported source revision '+h.revision.slice(0,10),url:upstream+'/tree/'+h.revision,credit:'View source tree'})));
  const special=r.id==='RamseyNumbers.ramsey_number_three_three';
  const facts=`<div class="flex">${badge(s)}${r.variant?'<span class="badge purple">Variant</span>':''}</div><p>${statuses[s][2]}</p>`+
    (r.variant?'<p>This status applies only to this variant.</p>':'')+
    (r.conflicts.length?`<p><b>Conflicting evidence</b><br>${r.conflicts.map(esc).join('<br>')}</p>${r.archived?'':'<a href="triage.html?problem='+enc(r.id)+'">Compare the reports</a>'}`:'')+
    `<span class="labels">Local review</span>${ledger.verified.includes(r.id)?'Verified in this review snapshot':claims.length?'See the receipt history':'No review in this snapshot'}
    <p class="review-status small"><span role="status" aria-atomic="true">Checking for receipts awaiting publication…</span> <a href="https://github.com/blakestone-x/Finish-Math-Responsibly/blob/main/ledger/events.jsonl" rel="noreferrer">Public ledger</a></p>
    <span class="labels">Lean statement</span>${r.formal?href(r.formal,'Inspect pinned statement'):'No formal link supplied'}
    <span class="labels">Upstream proof file</span>${r.proof?href(upstream+'/blob/'+rev+'/proofs/'+enc(r.id)+'.lean','Inspect file at source'):r.proof===null?'Listing unavailable':'No matching filename'}<p class="small">A matching filename alone says nothing about correctness.</p>`;
  const evidence=entries([
    ...r.evidence.map(([type,path])=>`<span class="labels">${esc(type)}</span>${href(upstream+'/blob/'+rev+'/'+path,path)}`),
    ...r.references.map((url,i)=>href(url,(i+1)+' · '+safeHost(url))),
    ...references.map(o=>href(o.url,o.source+' · '+o.title)+`<p class="small">${esc(o.note)}</p>`)
  ]);
  const noGuide=`<p>This entry indexes a source statement. Read the original for the full question, hypotheses and author history. A title alone is insufficient to identify the target.</p><div class="flex">${href(original,'Read original statement','btn')}${r.formal?href(r.formal,'Lean target','btn'):''}</div>`;
  main.innerHTML=crumb(r.id)+`<section class="intro"><h1>${tex(titleOf(r))}</h1>
    <div class="flex small">${r.fields.map(f=>href(idx({field:f}),f)).join(' · ')}${r.fields.length?' · ':''}${href(idx({source:r.source}),r.source)}${d?' · Research guide':''}</div>
    <div class="flex">${href(original,'Read source','btn primary')}<button id="action">${icon('plus')} Contribute</button>${saveButton(r.id)}<button id="share">${icon('copy')} Copy link</button><button id="export">${icon('download')} JSON</button></div></section>
    <div class="layout"><div>
    ${block('The question',d?`<p class="statement">${tex(d.statement)}</p><p>${esc(d.proposer)} · ${esc(d.year)}</p><h3>Why it matters</h3><p>${tex(d.significance)}</p><h3>What makes it difficult</h3><p>${tex(d.difficulty)}</p>`:noGuide)}
    ${d?block('What we know',`<p>${tex(d.progress)}</p><h3>Scope and remaining questions</h3><p>${tex(d.remaining)}</p>${special?'<p><a href="verify.html">Replay the finite certificate</a></p>':''}`)+block('Research history',timeline(d.timeline)) :''}
    ${r.id==='mo-172723'?block('Test the diagonal bound',FmrCube.html()+'<div class="flex"><a class="btn" href="triage.html?problem=mo-172723">Compare the reports</a>'+href(doc('docs/CUBE.md'),'Read the argument','btn')+href(doc('tools/cube.py'),'Check with Python','btn')+'</div>'):''}
    ${block('Connections',graph(r,rel)+(d?`<div class="flex"><a class="btn" href="atlas.html#p/${enc(r.id)}">Explore the atlas</a><a class="btn" href="history.html?problem=${enc(r.id)}">Compare histories</a></div>`:''))}
    <div id="linkedMath"></div>
    ${FmrCredit.problem(r.id)}
    ${block('Research activity',activity.length?entries(activity.map(eventCard)):'<p>No local research notes have been recorded. Share an obstacle, a failed approach or a request for collaboration.</p>'+href(issue('research',r),'Share research','btn'))}
    ${block('Claims and reviews',(claims.length?entries(claims.map(claimCard)):'<p>No claims in this review snapshot. Check open issues for submissions awaiting intake.</p>')+`<div class="flex">${href(issue('proof',r),'Submit a result','btn')}${`<a class="btn" href="submit.html?problem=${enc(r.id)}">Prepare a receipt</a>`}${href(project+'/issues?q='+enc('is:issue "'+r.id+'"'),'Find submissions')}</div>`)}
    </div><aside class="aside">
    ${block('Evidence status',facts)}
    ${['TwinPrimes.twin_primes','GoldbachConjecture.goldbach','Mersenne.infinitely_many_mersenne_primes'].includes(r.id)?block('Related theorem','<p>Mathlib proves that primes are unbounded. This gives no control over gaps, sums or the form of a prime.</p><a href="verify.html#primes">Check the theorem and axioms</a>'):''}
    ${r.id==='EulerSumOfPowers.eulers_sum_of_powers_conjecture'?block('Check the exponent','<p>This target requires k ≥ 6. The classic counterexample uses k = 5.</p><a href="verify.html#euler">Compare the two statements</a>'):''}
    ${block('Source record',`${sourceMismatch(r)?'<p><b>Source correction</b><br>The '+href(r.url,'imported link')+' points to twin primes. See the '+href(original,'corrected reference')+' and the pinned Lean statement.</p>':''}${titleOf(r)!==r.title?'<span class="labels">Imported title</span>'+esc(r.title):''}<span class="labels">Source credits</span>${cite(r)}<span class="labels">Catalog ID</span><code>${esc(r.id)}</code><span class="labels">Source snapshot</span>${href(r.metadataUrl||upstream+'/tree/'+rev,rev.slice(0,12))} · ${fmt(manifest.synced)}${r.date?'<span class="labels">Latest source assessment</span>'+esc(r.date):''}<div class="flex">${r.source!=='Finish Math Responsibly'?href(upstreamRef,'Upstream record'):''}${href(doc('NOTICE.md'),'Reuse terms')}</div>`)}
    ${block('Evidence links',r.evidence.length||r.references.length||references.length?evidence:'<p>No additional status evidence is linked in this snapshot.</p>')}
    ${block('Record history',(changes.length?timeline(changes):'<p>No recorded changes since intake.</p>')+`<p>${href(project+'/commits/main/dist/catalog.json.gz','All catalog editions')}</p>`)}
    ${block('Corrections',`<p>Flag missing credit, a mistranslation or a gap in the proof. Earlier versions stay in the record.</p>${href(issue('correction',r),'Request correction','btn')}`)}
    </aside></div>`;
  FmrMathRelated.problem($('#linkedMath'),r.id);
  if(r.id==='mo-172723') FmrCube.bind();
  $('#action').onclick=()=>contribute(r);
  $('#share').onclick=async()=>{try{await navigator.clipboard.writeText(location.href);toast('Link copied');}catch{showDialog('Permanent link','<p class="hash">'+esc(location.href)+'</p>');}};
  // A refresh can finish while a dialog keeps this record on screen.
  const credits=FmrCredit.histories(r.id);
  $('#export').onclick=()=>download({source:rev,record:r,recommendedReference:original,sourceMismatch:sourceMismatch(r),guide:d,credits,claims,activity,changes,connections:rel,license:doc('NOTICE.md')},r.id+'.json');
}
function person(name) {
  const authored=records.filter(r=>r.authors.includes(name));
  const login=name.toLowerCase(), matchesLogin=value=>value.toLowerCase()===login;
  const research=events.filter(e=>matchesLogin(e.actor));
  const claims=ledger.claims.filter(c=>c.events.some(e=>matchesLogin(e.actor))||c.participants.some(matchesLogin));
  main.innerHTML=crumb('Source credits')+intro(name,'Source names match exactly. GitHub logins match regardless of capitalization. Different people can share a name. This is not an identity verification or ranking.')+
    FmrCredit.person(name)+block('Contribution history',research.length||claims.length?entries([...research.map(eventCard),...claims.map(claimCard)]):'<p>No local contributions linked to this name.</p>')+
    block('Source credits · '+num(authored.length),table(authored.slice(0,30))+(authored.length>30?href(idx({q:name}),'Search all matches','btn'):''));
}


const metrics=items=>`<div class="metrics">${items.map(([label,value])=>`<div><div class="kpi">${num(value)}</div><p class="small">${esc(label)}</p></div>`).join('')}</div>`;
function sourceSummary(){
  const groups=Object.entries(manifest.sources||{}).sort((a,b)=>b[1].total-a[1].total);
  const total=Object.values(manifest.inputs).reduce((a,b)=>a+b,0);
  const report=groups.map(([source,g])=>`<tr><td>${href(idx({source}),source)}<div class="hbar"><span style="width:${100*(1-(g.counts.unassessed||0)/g.total)}%"></span></div></td><td>${num(g.total)}</td><td>${num(g.counts.unassessed||0)}</td><td>${num(g.conflicts)}</td><td>${num(g.missingUrl)}</td><td>${num(g.archived)}</td></tr>`).join('');
  const downloads=[['catalog.json.gz','Catalog · JSON.gz'],['manifest.json','Manifest'],['changes.json','Changes'],['reviews.json','Reviews']];
  main.innerHTML=intro('Coverage & provenance','Every row keeps its source ID. Multiple formulations can refer to the same mathematical question. Counts describe indexed records, never a census of unsolved mathematics.')+
    metrics([['Indexed records',manifest.total],['Repeated IDs merged',manifest.duplicates],['Conflicts',manifest.conflicts||0],['Archived',manifest.archived||0]])+
    block('Snapshot · '+fmt(manifest.synced),`<p>${num(total)} source rows reconciled against ${href(upstream+'/tree/'+manifest.revision,'revision '+manifest.revision.slice(0,10))}. All collections in the table were read at ${esc(manifest.synced)}.
      ${manifest.proofFiles==null?'The proof directory was unavailable in this edition. File presence is unknown.':num(manifest.matchedProofs)+' IDs match proof filenames among '+num(manifest.proofFiles)+' upstream files. Reduction steps without a catalog target are excluded.'}</p>
      <p class="small" id="freshness">${esc(syncNote)}</p>
      <div class="flex">${href(idx({evidence:'conflicts'}),'Inspect conflicts','btn')}${href(project+'/actions/workflows/refresh.yml','Sync runs','btn')}${href(doc('docs/SOURCES.md'),'Source notes','btn')}</div>
      <details><summary>Audit the counts and content hash</summary>
      ${entries(Object.entries(manifest.inputs).map(([k,v])=>`<code>${esc(k)}</code> · ${num(v)} read${manifest.declared[k]&&manifest.declared[k]!==v?' · '+num(manifest.declared[k])+' declared':''}`))}
      <p>SHA-256 of compressed catalog</p><code>${esc(manifest.sha256)}</code>
      <p>${num(manifest.unmatchedStatements.length)} unmatched statement IDs and ${num(manifest.unmatchedEvidence.length)} unmatched evidence IDs are in the manifest.</p></details>`)+
    block('Collections',`<p>Bars show the share with a source assessment, including disputed claims. The full size of each external collection is unknown. Select a collection to browse its records.</p><div class="tablebox"><table><thead><tr><th>Source</th><th>Records</th><th>Unassessed</th><th>Conflicts</th><th>No original URL</th><th>Archived</th></tr></thead><tbody>${report}</tbody></table></div>`)+
    block('Direct references',`<p>Manually curated links to publisher archives and formal libraries. These are separate from the automated import.</p>${collections.map(c=>`<details><summary>${esc(c.name)} · ${num(c.records.length)} links</summary><p>${esc(c.scope)} ${href(c.url,'Source')} · Checked ${esc(c.checked)}</p><p class="small">${esc(c.license)}</p>${entries(c.records.map(r=>href(r.url,r.title)+'<p>'+esc(r.note)+'</p>'+(r.id?href(urlFor(r.id),'Problem record'):'')))}</details>`).join('')}`)+
    block('Downloads & API',`<div class="flex">${downloads.map(([file,label])=>`<a class="btn" download href="${activeBase+file}">${icon('download')} ${label}</a>`).join('')}</div><p>${href(doc('docs/API.md'),'Public data and self-hosted API')} · ${href(doc('docs/SCHEMA.md'),'Column definitions')} · ${href(doc('docs/AUDIT.md'),'Audit commands')} · ${href(doc('NOTICE.md'),'Licenses and attribution')}</p><p>Public snapshots are served as files. The optional search server can run on your own machine.</p>`);
}
function reports(){
  const queue=ledger.claims.filter(c=>['submitted','in_review','challenged','contested'].includes(c.status)), conflicts=records.filter(r=>r.conflicts.length);
  const recent=(keys)=>records.filter(r=>keys.includes(stateOf(r))&&r.date).sort((a,b)=>String(b.date||'').localeCompare(a.date||'')).slice(0,5);
  const renderRecent=rows=>entries(rows.map(r=>`<div class="row">${href(urlFor(r.id),r.title)}${badge(r.status)}</div><p class="small">Source assessment · ${fmt(r.date)}</p>`));
  main.innerHTML=intro('Recent source reports','A submission records a claim. Two independent human reviewers check the target, prior work and proof against fixed versions. Challenges remain visible.')+
    metrics([['Local claims',ledger.claims.length],['Awaiting action',queue.length],['Verified here',ledger.verified.length],['Source conflicts',conflicts.length]])+
    `<div class="layout"><div>${block('Independent review queue',queue.length?entries(queue.map(claimCard)):`<p>No claims have been entered for local review. GitHub issues can arrive before a maintainer registers a receipt.</p><div class="flex">${href(project+'/issues','Check public intake','btn')}${href('#demo','Try a review','btn')}</div>`)}
    ${block('Source conflicts',`<p>Help reconcile conflicting classifications with an exact citation. A conflict stays visible until the evidence changes.</p>${entries(conflicts.slice(0,4).map(r=>href(urlFor(r.id),r.title)+'<p>'+esc(r.conflicts.join(' · '))+'</p>'))}${href(idx({evidence:'conflicts'}),'All conflicting records','btn')}`)}
    ${block('Recent solution reports',renderRecent(recent(['reported','known'])))}
    ${block('Recently flagged statements',renderRecent(recent(['flagged'])))}
    ${ledger.claims.length?block('Full local history',entries(ledger.claims.map(claimCard))):''}</div><aside class="aside">
    ${block('Ways to help',entries([href(idx({status:'pending'}),'Check pending targets'),href(idx({status:'unassessed'}),'Find prior results'),href(idx({status:'flagged'}),'Repair a statement'),href(issue('research'),'Request collaboration'),href('#checks','Reproduce a verification')]))}
    ${block('Research in progress',events.length?entries(events.map(eventCard)):'<p>No local notes yet. Registering interest never reserves a problem.</p>'+href(issue('research'),'Share an approach','btn'))}
    ${block('Accountability',entries([href(doc('docs/REVIEWS.md'),'Review requirements'),href(doc('docs/ATTRIBUTION.md'),'Credit and priority'),href(doc('ledger/events.jsonl'),'Event log'),href(issue('appeal'),'File an appeal')]))}
    </aside></div>`;
}
function policySummary() {
  main.innerHTML=intro('Standards of evidence','We keep the question, the submitted claim and each independent check separate. Every label should be traceable to a source and open to correction.')+
    `<div class="layout"><div>${block('How a result earns local verification',entries([
      '<h3>Freeze the claim</h3><p>A signed-in contributor posts a dated receipt with hashes of the exact statement and artifact. Credit includes collaborators, previous work, formalizers and any AI assistance.</p>',
      '<h3>Check the question</h3><p>An independent reviewer compares definitions, quantifiers, hypotheses and excluded cases with the original, then documents a prior-work search. A formal proof of a weaker theorem cannot close the original problem.</p>',
      '<h3>Check the argument</h3><p>A different reviewer checks the proof or counterexample and its assumptions. Formal and computational work must be reproducible. Only a full proof or disproof with both approvals and a positive novelty assessment counts as locally verified.</p>',
      '<h3>Keep objections visible</h3><p>A recorded challenge suspends verification. Reopening requires fresh approvals. Earlier contributions and corrections stay in the ledger.</p>'
    ])+`<div class="flex">${href('#checks','Inspect real checks','btn')}${href('#demo','Walk through review','btn')}</div>`)}
    ${block('Source labels',entries(Object.keys(statuses).map(k=>badge(k)+'<p>'+esc(statuses[k][2])+'</p>')))}
    </div><aside class="aside">
    ${block('Permanent principles',`<p>Free access. No advertising, paid placement or lab rankings. The same evidence standard applies to human, assisted and autonomous work.</p><p>A timestamp records a submission. It cannot establish historical priority by itself.</p>${href(doc('PRINCIPLES.md'),'Read the principles','btn')}`)}
    ${block('Policies',entries([['GOVERNANCE.md','Governance and appeals'],['CONTRIBUTING.md','Contribution guide'],['docs/REVIEWS.md','Review procedure'],['docs/ATTRIBUTION.md','Who gets credit'],['docs/FORMAL.md','Formal verification'],['docs/AGENTS.md','Responsible AI use'],['CODE_OF_CONDUCT.md','Code of conduct'],['PRIVACY.md','Privacy'],['NOTICE.md','Licensing'],['ROADMAP.md','Limits and roadmap']].map(([p,t])=>href(doc(p),t))))}
    ${block('What automation cannot do','<p>Receipt checks can establish which public account posted which bytes. They cannot independently establish a person’s identity, resolve a priority dispute or guarantee mathematical truth. This project is still recruiting independent reviewers.</p>')}
    </aside></div>`;
}
function demo(){
  const t=walk.steps[walkAt];
  const examples=[
    ['GoldbachConjecture.goldbach','An open question','Compare a finite computation with a universal claim, then follow the implication to ternary Goldbach.'],
    ['CollatzConjecture.collatz_conjecture','Substantial progress','See what “almost all” allows and why one exceptional trajectory matters.'],
    ['ComplexityTheory.P_ne_NP','Competing claims','Compare an attempted separation with a withdrawn algorithm.'],
    ['mo-172723','Why reviewers disagree','Move a diagonal through a Hadamard block. Count every sign input and see which bound the counterexample defeats.'],
    ['ABC.abc','A published dispute','Read the critique alongside the author’s response.'],
    ['Erdos969.erdos_969.variants.prime_number_theorem','A formalized result','Follow an external proof archive without transferring its status to the parent question.']
  ];
  main.innerHTML=intro('Two minutes with the index','Follow one claim from the original question to the evidence, then see what happens when a reviewer finds a gap.')+
    `<div class="layout"><div>${block('Research records',entries(examples.map(([id,label,desc])=>`<span class="small">${label}</span><h3>${href(urlFor(id),byId.has(id)?titleOf(byId.get(id)):id)}</h3><p>${desc}</p>`)))}
    ${block('Reproducible verification',`<p>Check a finite certificate covering 32,768 colorings. Change an exponent and see why a counterexample leaves a related conjecture open. Compare the two Mathlib runs on primes.</p><p><a class="btn primary" href="verify.html">Run the checks</a> <a class="btn" href="history.html">Compare histories</a> <a class="btn" href="atlas.html">Explore the atlas</a></p><a href="verify.html#primes">Compare the two Mathlib runs</a>`)}</div>
    <aside class="aside" id="walk">${block('Try a review',`<p class="small">${esc(walk.label)}. The real ledger code processes these fixture events offline.</p><div class="flex">${walk.steps.map((a,i)=>`<button data-stage="${i}" class="${i===walkAt?'primary':''}" aria-label="${esc(a.title)}" aria-pressed="${i===walkAt}">${i+1}</button>`).join('')}</div>
    <div class="entries"><div><h3>${esc(t.title)}</h3><p>${esc(t.explanation)}</p><div class="flex"><span class="badge ${t.verified?'positive':t.status==='challenged'?'negative':'blue'}">${esc(t.status.replaceAll('_',' '))}</span>Round ${t.round} · ${Object.keys(t.approvals).length} of 2 reviews</div></div></div>
    <button id="nextStep" class="primary">${walkAt===walk.steps.length-1?'Restart example':'Next step'}</button>
    <details><summary>Inspect fixture event</summary><pre>${esc(JSON.stringify(t.event,null,2))}</pre></details><p>${href(doc('docs/QA.md'),'Replay this test yourself')}</p>`)}
    ${block('Take part',`<p>Choose a real problem to submit a result, post a correction or offer an independent check.</p><div class="flex">${href('#review','Review ledger','btn')}${href('#coverage','Data coverage','btn')}<a href="triage.html" class="btn">Source conflicts</a></div>`)}
    </aside></div>`;
  function setStep(i){walkAt=i;demo();$('#nextStep').focus({preventScroll:true});}
  $$('[data-stage]').forEach(b=>b.onclick=()=>setStep(Number(b.dataset.stage)));
  $('#nextStep').onclick=()=>setStep((walkAt+1)%walk.steps.length);
}


let formalIndex;
let syncNote='Using the bundled edition. Checking the latest public manifest…';
function route(stay=false){
  clearTimeout(filterTimer);
  if(modal.open)modal.close();
  const [page,params]=parseHash(), [kind,...rest]=page.split('/');
  let arg;try{arg=decodeURIComponent(rest.join('/'));}catch{arg='';}
  current=null;
  $$('nav a').forEach(a=>{
    const active=a.hash==='#'+({p:'index',saved:'index',demo:'methods',checks:'methods',receipt:'review',person:'review'}[kind]||kind);
    a.classList.toggle('current',active);if(active)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
  });
  if(kind==='p'&&byId.has(arg))recordPage(byId.get(arg));
  else if(kind==='coverage')main.innerHTML=FmrCoverage.render(manifest,formalIndex,collections,delta,activeBase);
  else if(kind==='sources')sourceSummary();
  else if(kind==='reports')reports();
  else if(kind==='policies')policySummary();
  else if(kind==='credits')main.innerHTML=intro('Contributor directory','Browse cited contributions by name. Each attribution links to its source and the relevant mathematical record.')+FmrCredit.directory();
  else if(kind==='review'){
    main.innerHTML=FmrReview.render(ledger,events,walk);
    FmrReview.bind();
  }
  else if(kind==='methods')main.innerHTML=FmrStandards.render();
  else if(kind==='checks'){location.replace('verify.html');return;}
  else if(kind==='person'&&arg)person(arg);
  else if(kind==='demo')demo();
  else if(kind==='receipt'&&byId.has(arg)){
    current=byId.get(arg);
    main.innerHTML=crumb(current.id)+intro(current.title,href(urlFor(arg),'Back to problem')+' · '+href(issue('proof',current),'Open a claim issue'));
    window.buildReceiptForm(main,{id:arg,title:current.title,project});
  }else if(['index','saved','content'].includes(kind))renderIndex(params,kind);
  else main.innerHTML=intro('Record not found','This ID may be missing from the current edition. '+href('#index','Search the catalog')+' or '+href(issue('correction'),'report the missing ID')+'.');
  const saveCredits = $('#download-credits',main);
  if (saveCredits) {
    const displayed = credit;
    saveCredits.onclick = () => download(displayed,'credit.json');
  }
  const notice = $('.review-status',main);
  if (notice && window.FmrReviewStatus?.show) window.FmrReviewStatus.show(notice,{ledger,events,credit},byId,kind==='p' ? current?.id : undefined);
  else if (notice) $('[role=status]',notice).textContent='Receipt comparison unavailable. Check the public ledger for corrections.';
  document.title=($('h1',main)?.textContent||'Research')+' · Finish Math Responsibly';
  if(!stay){window.scrollTo(0,0);main.focus({preventScroll:true});}
}
main.addEventListener('click',e=>{
  if(e.target.closest('a,[data-tab]'))clearTimeout(filterTimer);
  const b=e.target.closest('[data-save]');
  if(b){
    const key=b.dataset.save;
    if(saved.has(key))saved.delete(key);else saved.add(key);
    remember('saved',[...saved]);
    const [p,q]=parseHash();
    if(p==='saved'||q.get('tab')==='saved')route(true);
    else{
      const replacement=el('div');replacement.innerHTML=saveButton(key);
      const fresh=replacement.firstElementChild;b.replaceWith(fresh);fresh.focus({preventScroll:true});
      const count=$('[data-tab=saved] .count');if(count)count.textContent=num(saved.size);
    }
    toast(saved.has(key)?'Saved to this browser':'Removed from saved');return;
  }
  const row=e.target.closest('.gridrow[data-id]');
  if(row&&!e.target.closest('a,button')&&!getSelection().toString())location.hash=urlFor(row.dataset.id);
});
document.addEventListener('keydown',e=>{
  if(e.key==='/'&&!modal.open&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&!e.target.closest('input,textarea,select,[contenteditable]')){
    e.preventDefault();if(!$('input[type=search]')){history.pushState(null,'','#index');route();}
    $('input[type=search]')?.focus();
  }
});
function accept(snapshot,base,attribution){
  indexData(snapshot.data,attribution);
  ({manifest,ledger,delta}=snapshot);activeBase=base;
}
function catalogIds(data){
  const column=data.columns.indexOf('id');
  const ids=new Set(data.rows.map(row=>row[column]));
  if(column<0 || ids.size!==data.rows.length || data.rows.some(row=>
      typeof row[column]!=='string' || !row[column].trim()))throw new Error('Invalid catalog IDs');
  return ids;
}
let credit;
async function start(){
  const [local,inventory,initial]=await Promise.all([get('manifest.json'),get('formal-index.json').catch(()=>null),get('credit.json')]);
  formalIndex=inventory;
  const [bundle,guide,notes,tour,bridges]=await Promise.all([
    readCatalog('',local),get('dossiers.json'),get('research.json'),get('walkthrough.json'),get('collections.json')
  ]);
  FmrContinuity.check(null,{ledger:bundle.ledger,events:notes.events,credit:initial},catalogIds(bundle.data));
  dossiers=guide;events=notes.events;walk=tour;collections=bridges;credit=initial;
  accept(bundle,'',initial);
  FmrCredit.install(initial);
  indexActivity();
  route(true);addEventListener('hashchange',()=>route());
  try{
    const [remote,activity,register]=await Promise.all([
      get(baseURL+'manifest.json'),get(baseURL+'research.json'),get(baseURL+'credit.json')
    ]);
    if(remote.schema!==2 || remote.synced<local.synced)throw new Error('Older or incompatible edition');
    const same=remote.sha256===local.sha256;
    if(!same && remote.synced===local.synced)throw new Error('Conflicting editions');
    const fresh=same?null:await readCatalog(baseURL,remote);
    const reviews=fresh?fresh.ledger:await get(baseURL+'reviews.json');
    const ids=fresh?catalogIds(fresh.data):byId;
    const changed=checkHistory(ledger,events,reviews,activity,ids);
    FmrContinuity.check({ledger,events,credit},{ledger:reviews,events:activity.events,credit:register},ids);
    const affected=new Set(register.events.slice(credit.events.length).map(e=>e.problem));
    const newCredits=affected.size>0;
    if(fresh){
      const inventory=await get(baseURL+'formal-index.json').catch(()=>null);
      accept(fresh,baseURL,register);
      formalIndex=inventory;
    }
    FmrCredit.install(register);
    if(same && changed)activeBase=baseURL;
    ledger=reviews;events=activity.events;credit=register;
    if(fresh || changed)indexActivity();
    // Credit corrections can arrive without a new catalog or any research notes.
    if(same)for(const id of affected)indexRecord(byId.get(id),activityByProblem.get(id));
    syncNote=fresh?'Using the catalog snapshot retrieved from GitHub.':'The catalog matches the copy retrieved from GitHub. Review, research and credit histories checked for consistency.';
    if(fresh || changed || newCredits){
      const editing=document.activeElement?.closest('input,textarea,select')||modal.open||location.hash.startsWith('#receipt/');
      if(!editing&&(!location.hash.startsWith('#demo')||changed))route(true);
      else toast('New public evidence available. Reload after saving your draft.');
    }
  }catch{syncNote='Showing bundled records. Check the public ledger for later corrections.';}
  if($('#freshness'))$('#freshness').textContent=syncNote;
}
start().catch(error=>{
  console.error(error);
  main.innerHTML=intro('Catalog unavailable','The snapshot did not load or pass its integrity check. '+href(project+'/tree/main/dist','Browse the source files')+' or reload to retry.');
});

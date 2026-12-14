'use strict';
// The imported collection is independent of catalog status and review evidence.
(() => {
  const source = 'blakestone-x/math';
  const pathURL = path => path.split('/').map(encodeURIComponent).join('/');
  const validPath = p => typeof p==='string' && !/[\x00-\x1f\x7f\\]/.test(p) &&
    p.split('/').every(v => v && v!=='.' && v!=='..');
  const hex = s => typeof s==='string' && /^[a-f0-9]{40}$/.test(s);
  const hash = s => typeof s==='string' && /^[a-f0-9]{64}$/.test(s);
  const validVersion = (digest,size) => hash(digest) && Number.isSafeInteger(size) &&
    size>=0 && size<=110*1024*1024;
  const norm = s => s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const count = i => i<0 ? -i-1 : i;
  function assert(ok) { if(!ok) throw Error('Incomplete research archive'); }
  function metadata(m) {
    assert(m.schema===1 && m.source===source && hex(m.revision) && hash(m.sha256)
      && (!Object.hasOwn(m,'catalogIdsSha256') || hash(m.catalogIdsSha256))
      && (!Object.hasOwn(m,'priorVersionsSha256') || hash(m.priorVersionsSha256))
      && Number.isSafeInteger(m.size) && m.size>0 && m.size<=24*1024*1024
      && ['commits','folders','active','archived'].every(key=>
        Number.isSafeInteger(m.counts[key]) && m.counts[key]>=0) && m.counts.commits>0);
    return m;
  }
  // Align with edits. Deletions have no bytes. Legacy editions only identify
  // the newest surviving content, including for paths since removed from main.
  function versionsFor(path,sha256,size,edits,prior) {
    const pairs=prior?.get(path);
    let newest=true, used=0;
    const versions=edits.map(edit=>{
      if(edit<0)return null;
      if(newest){newest=false;return {sha256,size};}
      if(!prior)return null;
      assert(Array.isArray(pairs));
      const pair=pairs[used++];
      assert(Array.isArray(pair) && pair.length===2 && validVersion(pair[0],pair[1]));
      return {sha256:pair[0],size:pair[1]};
    });
    if(used){
      assert(used===pairs.length);
      prior.delete(path);
    }
    return versions;
  }
  function unpack(m,d) {
    metadata(m);
    assert(Object.hasOwn(d,'catalogIdsSha256')===Object.hasOwn(m,'catalogIdsSha256') &&
      d.catalogIdsSha256===m.catalogIdsSha256);
    const {cards, commits}=d;
    const complete=Object.hasOwn(d,'priorVersions');
    assert(complete===Object.hasOwn(m,'priorVersionsSha256'));
    if(complete)assert(d.priorVersions && typeof d.priorVersions==='object' && !Array.isArray(d.priorVersions));
    const prior=complete?new Map(Object.entries(d.priorVersions)):null;
    assert(d.source===source && d.schema===1 && d.revision===m.revision &&
      commits[0][0]===m.revision && commits[0][1]===m.committed &&
      commits.length===m.counts.commits && cards.length===m.counts.folders+1 &&
      d.files.length===m.counts.active+m.counts.archived);
    const seen=new Set();
    for(const row of commits){
      assert(Array.isArray(row) && row.length===3);
      const [oid,ts,label]=row;
      assert(hex(oid) && !seen.has(oid) &&
        Number.isSafeInteger(ts) && ts>=0 && ts<1e11 && typeof label==='string');
      seen.add(oid);
    }
    const groups = new Map(), paths = new Map(), related = new Map(), changes=commits.map(()=>[]);
    for(const c of cards){
      assert(!groups.has(c.folder) && (c.folder==='' || validPath(c.folder)) &&
        typeof c.title==='string' && typeof c.summary==='string' &&
        Array.isArray(c.related) && new Set(c.related).size===c.related.length &&
        c.related.every(validId) && Array.isArray(c.signals) && c.signals.every(s=>typeof s==='string'));
      c.files=[];c.latest=Infinity;
      c.index=norm([c.folder,c.title,c.summary,...c.related,...c.signals].join(' '));
      groups.set(c.folder,c);
      for(const key of c.related){
        if(!related.has(key))related.set(key,[]);
        related.get(key).push(c);
      }
    }
    let active=0;
    const files=d.files.map(([path,sha256,size,edits,title])=>{
      assert(validPath(path)&&!paths.has(path)&&validVersion(sha256,size)
        &&typeof title==='string'&&Array.isArray(edits)&&edits.length&&edits.at(-1)>=0&&edits.every((v,i)=>
          Number.isSafeInteger(v)&&count(v)<commits.length&&
          (!i||(count(edits[i-1])<count(v)&&(v>=0||edits[i-1]>=0)))));
      const versions=versionsFor(path,sha256,size,edits,prior);
      const folder=path.includes('/')?path.split('/')[0]:'';
      const removed=edits[0]<0;
      const latest=count(edits[0]),rev=removed?commits[edits.find(n=>n>=0)][0]:m.revision;
      const item={path,sha256,size,title,folder,edits,versions,latest,removed,rev,
        ext:path.split('.').pop().toLowerCase(), index:norm(path+' '+title)};
      paths.set(path,item);
      for(const v of edits)changes[count(v)].push({item,deleted:v<0});
      if(!removed) {
        active++;
        const group=groups.get(folder);
        assert(group);
        group.files.push(item);
        group.latest=Math.min(group.latest,latest);
      }
      return item;
    });
    assert(active===m.counts.active && (!prior || prior.size===0));
    // Older manifests may omit the summary counts.
    for(const ext of ['pdf','lean']){
      if(Object.hasOwn(m.counts,ext))
        assert(m.counts[ext]===files.filter(f=>!f.removed && f.path.toLowerCase().endsWith('.'+ext)).length);
    }
    if(Object.hasOwn(m.counts,'linkedFolders'))
      assert(m.counts.linkedFolders===cards.filter(c=>c.related.length).length);
    for(const c of cards)assert(c.files.length && (!c.entry||paths.get(c.entry)?.folder===c.folder));
    cards.sort((a,b)=>a.latest-b.latest||a.title.localeCompare(b.title));
    files.sort((a,b)=>a.latest-b.latest||a.path.localeCompare(b.path));
    return {meta:m,commits,changes,cards,groups,paths,files,related};
  }
  // A remote base always names one immutable FMR commit, including for downloads.
  function partURL(base,suffix) {
    return base+'math-feed.json'+suffix;
  }
  async function fetchPart(base,suffix){
    const r=await fetch(partURL(base,suffix),{credentials:'omit',cache:'no-cache',redirect:'error',
      signal:AbortSignal.timeout(base?13000:28000),referrerPolicy:'no-referrer'});
    if(!r.ok || r.status!==200)throw Error('Archive unavailable');
    return suffix? r.arrayBuffer():metadata(await r.json());
  }
  async function digest(bytes){
    const sum=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(sum),b=>b.toString(16).padStart(2,'0')).join('');
  }
  const validId=id=>typeof id==='string' && id.length>0 &&
    !/^[\p{White_Space}\u001c-\u001f]|[\p{White_Space}\u001c-\u001f]$/u.test(id) && !/[\uD800-\uDFFF]/u.test(id);
  function unicodeOrder(a,b){
    for(let i=0;i<Math.min(a.length,b.length);i++){
      const delta=a.codePointAt(i)-b.codePointAt(i);
      if(delta)return delta;
    }
    return a.length-b.length;
  }
  function priorBytes(prior){
    // Match Python's Unicode code point order. Serializing the whole object
    // with JSON.stringify would also move integer-like filenames to the front.
    const keys=Object.keys(prior).sort(unicodeOrder);
    const entries=keys.map(k=>JSON.stringify(k)+':'+JSON.stringify(prior[k]));
    return new TextEncoder().encode('{'+entries.join(',')+'}\n');
  }
  // Check suggestions against the catalog a local link can open. Only a detail
  // view with suggested targets needs the compressed catalog.
  async function readCatalogIds(){
    const options={credentials:'omit',referrerPolicy:'no-referrer',cache:'no-cache',
      redirect:'error',signal:AbortSignal.timeout(28000)};
    const [manifest,payload]=await Promise.all(['manifest.json','catalog.json.gz'].map(path=>fetch(path,options)));
    assert(manifest.ok && manifest.status===200 && payload.ok && payload.status===200);
    const m=await manifest.json(), bytes=await payload.arrayBuffer();
    assert(m.schema===2 && hex(m.revision) && typeof m.synced==='string' && Number.isFinite(Date.parse(m.synced))
      && hash(m.sha256) && await digest(bytes)===m.sha256);
    const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    const {columns,rows,meta}=await new Response(stream).json();
    assert(meta.schema===m.schema && meta.revision===m.revision && meta.synced===m.synced && meta.total===m.total &&
      Array.isArray(rows) && rows.length>0 && rows.length===m.total && Array.isArray(columns));
    const key=columns.indexOf('id'), ids=new Set();
    assert(key>=0 && key===columns.lastIndexOf('id'));
    for(const row of rows){
      assert(Array.isArray(row) && validId(row[key]) && !ids.has(row[key]));
      ids.add(row[key]);
    }
    return fingerprint(ids);
  }
  async function fingerprint(ids){
    // Match tools/math_feed.py including the trailing newline.
    const canonical=JSON.stringify([...ids.keys()].sort(unicodeOrder))+'\n';
    return {ids,sha256:await digest(new TextEncoder().encode(canonical))};
  }
  let catalog;
  function localCatalog(){
    if(!catalog)catalog=readCatalogIds().catch(error=>{catalog=null;throw error;});
    return catalog;
  }
  function catalogLinks(meta,related,local,allTargets){
    if(!local)return {state:'unavailable',ids:[],missing:0};
    const ids=related.filter(id=>local.ids.has(id));
    const missing=related.length-ids.length;
    const state=!Object.hasOwn(meta,'catalogIdsSha256')?'legacy':
      meta.catalogIdsSha256===local.sha256?'current':'different';
    // A matching fingerprint promises that *every* suggested target exists.
    const conflict=state==='current' && (missing || (allTargets &&
      [...allTargets.keys()].some(id=>!local.ids.has(id))));
    if(conflict || (state!=='legacy' && !hash(meta.catalogIdsSha256)))
      return {state:'invalid',ids:[],missing};
    return {state,ids,missing};
  }
  async function open(base,m,publisher=null){
    const bytes=await fetchPart(base,'.gz');
    assert(bytes.byteLength===m.size && await digest(bytes)===m.sha256);
    const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    const body=await new Response(stream).json();
    const data=unpack(m,body);
    if(m.priorVersionsSha256)assert(await digest(priorBytes(body.priorVersions))===m.priorVersionsSha256);
    return Object.assign(data,{base,publisher});
  }
  function checkHistory(baseline,incoming){
    const delta=incoming.commits.length-baseline.commits.length;
    assert(!baseline.meta.catalogIdsSha256 || incoming.meta.catalogIdsSha256);
    assert(delta>=0 && (!baseline.meta.priorVersionsSha256 || incoming.meta.priorVersionsSha256));
    for(const [i,row] of baseline.commits.entries()){
      const next=incoming.commits[i+delta];
      assert(row.every((value,j)=>value===next[j]));
    }
    let retained=0;
    for(const file of incoming.files){
      const old=baseline.paths.get(file.path);
      if(!old){
        assert(file.edits.at(-1)<delta);
        continue;
      }
      retained++;
      // Only newly prepended commits can introduce more edits. Negative
      // deletion indices move farther below zero as the history grows.
      const extra=file.edits.length-old.edits.length;
      assert(extra>=0 && (!extra || count(file.edits[extra-1])<delta));
      for(let i=0;i<old.edits.length;i++){
        const edit=old.edits[i];
        assert(file.edits[i+extra]===(edit<0?edit-delta:edit+delta));
        const before=old.versions[i], after=file.versions[i+extra];
        if(before)assert(after && before.sha256===after.sha256 && before.size===after.size);
      }
    }
    assert(retained===baseline.files.length);
  }
  function sameManifest(a,b){
    const fields=['schema','source','revision','committed','sha256','size','catalogIdsSha256','priorVersionsSha256'];
    return fields.every(key=>a[key]===b[key]) &&
      Object.keys(a.counts).length===Object.keys(b.counts).length &&
      Object.keys(a.counts).every(key=>Object.hasOwn(b.counts,key) && a.counts[key]===b.counts[key]);
  }
  let initial, newer, checkedMinute, adopted, pending=false;
  async function update(previous){
    const {sha,base}=await window.FmrContinuity.resolveEdition();
    const meta=await fetchPart(base,'');
    if(previous && previous.meta.sha256===meta.sha256){
      assert(sameManifest(previous.meta,meta));
      // Reuse the checked bytes without changing the provenance of a view
      // still on screen or making the reader lose their place.
      return previous.base===base ? previous : {...previous,base,publisher:sha};
    }
    const incoming=await open(base,meta,sha);
    if(previous)checkHistory(previous,incoming);
    return incoming;
  }
  // Share the entire check, including recovery from a damaged local pair.
  // A slow request crossing a minute boundary must never race a newer check.
  function refresh(previous){
    const minute=Math.floor(Date.now()/60000);
    if(!pending && (!newer || checkedMinute!==minute)){
      pending=true;
      checkedMinute=minute;
      newer=update(previous).then(data=>adopted=data).finally(()=>{pending=false;});
    }
    return newer;
  }
  function load() {
    if(adopted)return Promise.resolve(adopted);
    if(!initial)initial=fetchPart('','').then(m=>open('',m)).catch(()=>refresh(null))
      .catch(error=>{initial=null;throw error;});
    return initial;
  }
  async function latest() {
    // If load itself had to recover from GitHub, it already did this check.
    const previous=adopted;
    const current=await load();
    return !previous && current.publisher ? current : refresh(adopted||current);
  }
  const api={load,latest,unpack,localCatalog,catalogLinks,fingerprint,norm,count,pathURL,validPath,partURL};
  if(typeof module!=='undefined')module.exports=api;
  else window.FmrArchive=api;
})();

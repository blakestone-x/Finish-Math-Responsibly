'use strict';
// The imported collection is independent of catalog status and review evidence.
(() => {
  const source = 'blakestone-x/math';
  const remote = 'https://raw.githubusercontent.com/blakestone-x/Finish-Math-Responsibly/main/dist/';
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
      && (!Object.hasOwn(m,'priorVersionsSha256') || hash(m.priorVersionsSha256))
      && Number.isSafeInteger(m.size) && m.size>0 && m.size<=24*1024*1024
      && Number.isSafeInteger(m.counts.commits) && m.counts.commits>0);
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
        [...c.related,...c.signals].every(s=>typeof s==='string'));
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
    for(const c of cards)assert(c.files.length && (!c.entry||paths.get(c.entry)?.folder===c.folder));
    cards.sort((a,b)=>a.latest-b.latest||a.title.localeCompare(b.title));
    files.sort((a,b)=>a.latest-b.latest||a.path.localeCompare(b.path));
    return {meta:m,commits,changes,cards,groups,paths,files,related};
  }
  // Share one manifest cache entry per minute. Each compressed payload gets its
  // own cache key so the previous edition cannot shadow a new digest.
  function partURL(base,suffix,digest) {
    const key=!base?'':suffix?'?sha256='+digest:'?minute='+Math.floor(Date.now()/60000);
    return base+'math-feed.json'+suffix+key;
  }
  async function fetchPart(base,suffix,digest){
    const r=await fetch(partURL(base,suffix,digest),{credentials:'omit',cache:'no-cache',
      signal:AbortSignal.timeout(base?13000:28000),referrerPolicy:'no-referrer'});
    if(!r.ok)throw Error('Archive unavailable');
    return suffix? r.arrayBuffer():metadata(await r.json());
  }
  async function digest(bytes){
    const sum=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(sum),b=>b.toString(16).padStart(2,'0')).join('');
  }
  function priorBytes(prior){
    // Match Python's Unicode code point order. Serializing the whole object
    // with JSON.stringify would also move integer-like filenames to the front.
    const keys=Object.keys(prior).sort((a,b)=>{
      for(let i=0;i<Math.min(a.length,b.length);i++){
        const delta=a.codePointAt(i)-b.codePointAt(i);
        if(delta)return delta;
      }
      return a.length-b.length;
    });
    const entries=keys.map(k=>JSON.stringify(k)+':'+JSON.stringify(prior[k]));
    return new TextEncoder().encode('{'+entries.join(',')+'}\n');
  }
  async function open(base,m){
    const bytes=await fetchPart(base,'.gz',m.sha256);
    assert(bytes.byteLength===m.size && await digest(bytes)===m.sha256);
    const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    const body=await new Response(stream).json();
    const data=unpack(m,body);
    if(m.priorVersionsSha256)assert(await digest(priorBytes(body.priorVersions))===m.priorVersionsSha256);
    return Object.assign(data,{base});
  }
  function checkHistory(baseline,incoming){
    const delta=incoming.commits.length-baseline.commits.length;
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
  let initial, newer, checkedMinute, adopted;
  function load() {
    if(adopted)return Promise.resolve(adopted);
    if(!initial)initial=fetchPart('','').then(m=>open('',m)).catch(async()=>open(remote,await fetchPart(remote,'')));
    return initial;
  }
  // Never replace a snapshot with an older branch, even if a commit date is skewed.
  async function latest() {
    const current=await load();
    const minute=Math.floor(Date.now()/60000);
    if(!newer||checkedMinute!==minute){
      checkedMinute=minute;
      newer=(async()=>{
        const previous=adopted||current;
        const meta=await fetchPart(remote,'');
        if(meta.sha256===previous.meta.sha256){
          assert(meta.priorVersionsSha256===previous.meta.priorVersionsSha256);
          return adopted||previous;
        }
        const incoming=await open(remote,meta);
        checkHistory(adopted||current,incoming);
        adopted=incoming;
        return adopted;
      })();
    }
    return newer;
  }
  const api={load,latest,unpack,norm,count,pathURL,validPath,partURL};
  if(typeof module!=='undefined')module.exports=api;
  else window.FmrArchive=api;
})();

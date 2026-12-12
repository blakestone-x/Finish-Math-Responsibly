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
  const norm = s => s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const count = i => i<0 ? -i-1 : i;
  function assert(ok) { if(!ok) throw Error('Incomplete research archive'); }
  function metadata(m) {
    assert(m.schema===1 && m.source===source && hex(m.revision) && hash(m.sha256)
      && Number.isSafeInteger(m.size) && m.size>0 && m.size<=24*1024*1024
      && Number.isSafeInteger(m.counts.commits) && m.counts.commits>0);
    return m;
  }
  function unpack(m,d) {
    metadata(m);
    const {cards, commits}=d;
    assert(d.source===source && d.schema===1 && d.revision===m.revision &&
      commits[0][0]===m.revision && commits[0][1]===m.committed &&
      commits.length===m.counts.commits && cards.length===m.counts.folders+1 &&
      d.files.length===m.counts.active+m.counts.archived);
    for(const [oid,ts,label] of commits)assert(hex(oid)&&Number.isSafeInteger(ts)&&typeof label==='string');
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
      assert(validPath(path)&&!paths.has(path)&&hash(sha256)&&Number.isSafeInteger(size)&&size>=0
        &&typeof title==='string'&&edits.length&&edits.at(-1)>=0&&edits.every((v,i)=>
          Number.isSafeInteger(v)&&count(v)<commits.length&&(!i||count(edits[i-1])<count(v))));
      const folder=path.includes('/')?path.split('/')[0]:'';
      const removed=edits[0]<0;
      const latest=count(edits[0]),rev=removed?commits[edits.find(n=>n>=0)][0]:m.revision;
      const item={path,sha256,size,title,folder,edits,latest,removed,rev,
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
    assert(active===m.counts.active);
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
  async function open(base,m){
    const bytes=await fetchPart(base,'.gz',m.sha256);
    assert(bytes.byteLength===m.size);
    const sum=await crypto.subtle.digest('SHA-256',bytes);
    assert(Array.from(new Uint8Array(sum),b=>b.toString(16).padStart(2,'0')).join('')===m.sha256);
    const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    const data=unpack(m,await new Response(stream).json());
    return Object.assign(data,{base});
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
        if(meta.sha256===previous.meta.sha256)return previous;
        const incoming=await open(remote,meta);
        const baseline=adopted||current;
        const delta=incoming.commits.length-baseline.commits.length;
        assert(delta>=0 && incoming.commits[delta][0]===baseline.meta.revision);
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

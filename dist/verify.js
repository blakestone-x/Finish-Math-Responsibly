'use strict';
// Pairs and triples are ordered lexicographically, starting with vertex zero.
function graph(n) {
  const edges = [], triangles = [];
  for (let a=0;a<n;a++) for (let b=a+1;b<n;b++) edges.push([a,b]);
  const index = (a,b)=>edges.findIndex(([i,j])=>i===a&&j===b);
  for (let a=0;a<n;a++) for (let b=a+1;b<n;b++) for (let c=b+1;c<n;c++) {
    triangles.push({vertices:[a,b,c], indices:[index(a,b),index(a,c),index(b,c)]});
  }
  return {edges,triangles};
}
function monochrome(bits,{indices:[i,j,k]}) {
  return bits[i]===bits[j] && bits[j]===bits[k];
}
function checkRamsey(text) {
  const [lower,...rows]=text.split('\n');
  if(rows.pop()!=='' || !/^[01]{10}$/.test(lower) || rows.length!==256 ||
      rows.some(row=>!/^[A-T]{128}$/.test(row))) throw Error('Certificate layout is invalid.');
  if(graph(5).triangles.some(t=>monochrome(lower,t))) throw Error('The five-point example contains a triangle of one color.');
  const triples=graph(6).triangles, upper=rows.join('');
  for(let i=0;i<32768;i++) {
    const witness=triples[upper.charCodeAt(i)-65];
    if(!monochrome(i.toString(2).padStart(15,'0'),witness)) throw Error('Invalid triangle for coloring '+i+'.');
  }
  return upper.length;
}
function powers(exponent) {
  const k=BigInt(exponent);
  return [[27n,84n,110n,133n].reduce((s,b)=>s+b**k,0n),144n**k];
}
async function digest(bytes) {
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
}
function decode(bytes) {
  // Keep any BOM as input so the same strict layout rules apply as in Python.
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
}
const receiptHashes = new Map([
  ['lean.json', '8b3ff3e424c87141494e02b456c98eb133d87c95a9129d1caf0c1d29961ac0f5'],
  ['prime-lean.json','85d97c9125c31cf4ac929c283be4588cc8fa35d97859cf108da8f7e3e63bbd09'],
  ['euler-lean.json','6ef8f7667c965a74ffc7e5328ae8c9e9f48eeffc683f1a6d7502921095583644']
]);
async function savedLeanLog(bytes, path='lean.json') {
  // Match the exact receipt bytes captured from each linked job.
  if(await digest(bytes)!==receiptHashes.get(path))throw Error('Unexpected Lean receipt.');
  return JSON.parse(decode(bytes)).log;
}
if(typeof module!=='undefined') module.exports={checkRamsey,graph,powers,savedLeanLog,decode};
if(typeof document!=='undefined') {
  const byId=id=>document.getElementById(id);
  function theme(value) {
    document.documentElement.dataset.theme=value;
    byId('theme').textContent=value==='dark'?'Light mode':'Dark mode';
  }
  let pref;
  try { pref=JSON.parse(localStorage.getItem('fmr-theme')); } catch {}
  theme(pref||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'));
  byId('theme').onclick=()=>{
    const next=document.documentElement.dataset.theme==='dark'?'light':'dark';
    theme(next);
    try {localStorage.setItem('fmr-theme',JSON.stringify(next));}catch{}
  };
  function select(ids,current) {
    for(const id of ids) byId(id).setAttribute('aria-pressed',String(id===current));
  }
  function draw(n) {
    select(['five','six'],n===5?'five':'six');
    byId('sweep').hidden=n===5;
    const {edges,triangles}=graph(n), coloring=Number(byId('coloring').value);
    const bits=n===5?'1001100101':coloring.toString(2).padStart(15,'0');
    const first=triangles.find(t=>monochrome(bits,t));
    const pts=Array.from({length:n},(_,i)=>[Math.round(127*Math.sin(i*2*Math.PI/n)),-Math.round(127*Math.cos(i*2*Math.PI/n))]);
    const red=first&&bits[first.indices[0]]==='1';
    const lines=edges.map(([i,j],k)=>{
      const [a,b]=pts[i],[x,y]=pts[j];
      return '<line class="'+(bits[k]==='1'?'rd':'bl')+(first?.indices.includes(k)?' key':'')+'" x1="'+a+'" x2="'+x+'" y1="'+b+'" y2="'+y+'"/>';
    });
    byId('drawing').innerHTML=(first?'<polygon class="'+(red?'red':'')+'" points="'+first.vertices.map(v=>pts[v].join(',')).join(' ')+'"/>':'')+
      lines.join('')+pts.map(([x,y],i)=>'<g transform="translate('+x+' '+y+')"><circle r="14"/><text text-anchor="middle" y="5">'+i+'</text></g>').join('');
    byId('reading').textContent=first?(red?'Red':'Blue')+' triangle through points '+first.vertices.join(', ')+'.':'No triangle has three edges of one color.';
    byId('which').textContent=coloring.toLocaleString('en-US');
  }
  byId('five').onclick=()=>draw(5);
  byId('six').onclick=byId('coloring').oninput=()=>draw(6);
  draw(6);
  function compare(k) {
    select(['k5','k6'],'k'+k);
    const [sum,power]=powers(k), superscript=k===5?'⁵':'⁶';
    byId('equation').textContent=[27,84,110,133].map(x=>x+superscript).join(' + ')+(sum===power?' = ':' ≠ ')+144+superscript;
    byId('sum').textContent=sum.toLocaleString('en-US');
    byId('power').textContent=power.toLocaleString('en-US');
    byId('match').textContent=sum===power?'Equal. This disproves the claim for fifth powers.':'Unequal. This one test cannot decide the general case.';
  }
  compare(5);
  for(const k of [5,6]) byId('k'+k).onclick=()=>compare(k);
  async function resource(path) {
    const r=await fetch(path,{credentials:'omit',signal:AbortSignal.timeout(12000)});
    if (!r.ok) throw Error('Could not read '+path);
    return r;
  }
  for(const [path, output] of [['lean.json','report'],['prime-lean.json','prime-log'],['euler-lean.json','euler-log']]){
    resource(path).then(r=>r.arrayBuffer()).then(bytes=>savedLeanLog(bytes,path)).then(log=>{
      byId(output).textContent=log;
    }).catch(()=>{byId(output).textContent='Could not verify the saved receipt. Inspect the linked run.';});
  }
  byId('replay').onclick=async()=>{
    const out=byId('result');
    byId('replay').disabled=true;
    out.className='result';
    out.textContent='Checking the certificate…';
    try {
      const [bytes,m]=await Promise.all([resource('ramsey.txt').then(r=>r.arrayBuffer()),resource('computation.json').then(r=>r.json())]);
      if(await digest(bytes)!==m.fingerprint) throw Error('The certificate differs from its digest.');
      const n=checkRamsey(decode(bytes));
      out.textContent='Passed here. All '+n.toLocaleString('en-US')+' witnesses and the five-point example check out.';
      out.className='result passed';
    } catch(e) {
      out.textContent='Verification incomplete. '+e.message;
      out.className='result failed';
    } finally {byId('replay').disabled=false;}
  };
}

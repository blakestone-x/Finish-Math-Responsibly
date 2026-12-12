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
async function get(url, json=true) {
  const response = await fetch(url, {credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(30000)});
  if (!response.ok) throw new Error('Unable to load '+url);
  return json ? response.json() : response.arrayBuffer();
}
async function readCatalog(base, manifest) {
  const [buffer, ledger, delta] = await Promise.all([
    get(base+'catalog.json.gz',false),get(base+'reviews.json'),get(base+'changes.json')
  ]);
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256',buffer))]
    .map(v=>v.toString(16).padStart(2,'0')).join('');
  if (manifest.sha256 !== digest || manifest.revision !== delta.revision) throw new Error('Snapshot mismatch');
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
  const data = await new Response(stream).json();
  if (data.meta.schema!==1 || manifest.revision!==data.meta.revision || data.rows.length!==manifest.total) {
    throw new Error('Catalog integrity check failed');
  }
  return {manifest, ledger, delta, data};
}

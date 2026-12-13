'use strict';
// Uses the same catalog, status vocabulary, formatting and routes as app.js.
// A single delegated handler survives main.innerHTML replacements on navigation.
window.FmrCoverage = (() => {
  let state;
  const formalRepo = 'https://github.com/google-deepmind/formal-conjectures';
  const pageSize = 20;
  const count = n => Number.isSafeInteger(n) ? num(n) : '—';
  const sum = list => list.reduce((a,b) => a+b,0);
  const pathURL = path => String(path).split('/').map(enc).join('/');
  const validPin = s => /^[a-f0-9]{40}$/i.test(s);
  const pin = s => validPin(s) ? s.slice(0,10) : 'unavailable';
  const docs = (file,label) => href(doc('docs/'+file+'.md'),label);
  const date = s => s && Number.isFinite(Date.parse(s)) ? esc(fmt(s)) : 'Date unavailable';
  const text = (label,value) => `<div><div class="kpi">${value}</div><p class="small">${esc(label)}</p></div>`;
  const tableBox = (caption,head,body) => `<div class="tablebox" tabindex="0" role="region" aria-label="${esc(caption)}">
    <table aria-label="${esc(caption)}"><thead><tr>${head.map(label=>`<th scope="col">${esc(label)}</th>`).join('')}</tr></thead>
    <tbody>${body}</tbody></table></div>`;
  const row = cells => `<tr>${cells.map(cell=>`<td>${cell}</td>`).join('')}</tr>`;
  const search = (id,label) => `<label class="search">${icon('search')}<input type="search" id="${id}" placeholder="${esc(label)}" aria-label="${esc(label)}"></label>`;
  // The separately published guides and audits belong to the deployed edition.
  function resource(name) {
    return ['catalog.json.gz','manifest.json','changes.json','reviews.json','research.json','formal-index.json','assignments.json','triage.json'].includes(name)
      ? state.base + name : name;
  }
  const file = (name,label) => `<a href="${esc(resource(name))}" rel="noreferrer">${esc(label)}</a>`;
  const pinnedInput = (name,m) => {
    if (name.startsWith('registry/')) return href(doc(pathURL(name)),name);
    if (!validPin(m.revision)) return esc(name);
    const kind = name==='content/proposals' ? 'tree' : 'blob';
    return href(upstream+'/'+kind+'/'+m.revision+'/'+pathURL(name),name);
  };
  const gaps = [
    ['missingUrl','Source URL'],['missingAuthors','Author'],['missingFields','Subject'],
    ['missingFormal','Formal link'],['missingEvidence','Evidence tag'],['missingParent','Parent ID']
  ];
  function inventory(m) {
    // Source status counts in the manifest include archived records. For a
    // schema 1 snapshot reconstruct the source breakdown from the loaded rows.
    const listed = new Map(Object.entries(m.sources || {}));
    const samples = new Map();
    const activeCounts = new Map();
    const paths = new Map();
    const prefix = formalRepo + '/blob/' + m.formalRevision + '/FormalConjectures/';
    if (typeof records !== 'undefined' && Array.isArray(records)) {
      for (const r of records) {
        if (!m.sources) {
          if (!listed.has(r.source)) listed.set(r.source,{active:0,total:0,archived:0,counts:{},variants:0,
            missingUrl:0,missingFormal:0,missingAuthors:0,missingFields:0,missingEvidence:0});
          const s = listed.get(r.source);
          s.total++;
          s.counts[r.status]=(s.counts[r.status]||0)+1;
          if (r.archived) s.archived++;
          else {
            s.active++;
            s.variants+=Number(!!r.variant);
            for (const [key,field] of [['missingUrl','url'],['missingFormal','formal'],['missingAuthors','authors'],
              ['missingFields','fields'],['missingEvidence','evidence']]) s[key]+=Number(!r[field]?.length);
          }
        }
        if (r.archived) continue;
        if (!activeCounts.has(r.source)) activeCounts.set(r.source,Object.create(null));
        const counts=activeCounts.get(r.source);
        counts[r.status]=(counts[r.status]||0)+1;
        if (!samples.has(r.source) && /^https?:\/\//.test(r.url)) samples.set(r.source,r);
        if (r.formal?.startsWith(prefix)) {
          let path;
          try {path=decodeURIComponent(r.formal.slice(prefix.length).split('#')[0]);} catch {continue;}
          if (!paths.has(path)) paths.set(path,[]);
          paths.get(path).push(r.id);
        }
      }
    }
    return {sources:[...listed],samples,paths,activeCounts};
  }
  function sourceRows(query='',sort='active',mode='summary') {
    const normalized=normalize(query);
    const shown=state.sources.filter(([name])=>normalize(name).includes(normalized));
    shown.sort(([a,x],[b,y])=>(sort==='name'?0:(y[sort]||0)-(x[sort]||0))||a.localeCompare(b));
    const heads = mode==='gaps' ? ['Source','Active',...gaps.map(g=>g[1])] :
      ['Source','Total','Active','Unassessed','Archived','Variants','Conflicts','Missing URL'];
    const body = shown.map(([name,s])=>{
      const sample=state.samples.get(name);
      const counts=state.activeCounts.get(name) || {};
      const unknown=counts.unassessed||0;
      const percent = s.active ? Math.min(100,Math.max(0,100*(1-unknown/s.active))) : 0;
      const bar = `<div class="hbar" title="${percent.toFixed(1)}% assessed" aria-hidden="true"><span style="width:${percent.toFixed(2)}%"></span></div>`;
      const details = Object.entries(counts).map(([status,n])=>
        href(idx({source:name,status}), (Object.hasOwn(statuses,status)?statuses[status][0]:status)+' · '+count(n))).join('<br>');
      const links=`${href(idx({source:name}),name)}${bar}<details><summary class="small" aria-label="Breakdown for ${esc(name)}">Breakdown</summary>
        <p class="small">${details}</p>${sample?`<p class="small">${href(urlFor(sample.id),'Example record')} · ${href(sample.url,'Original source')}</p>`:''}</details>`;
      const metric=(value,evidence)=>value>0?href(idx({source:name,evidence}),count(value)):count(value);
      const cells = mode==='gaps' ? [count(s.active),...gaps.map(([key])=>key==='missingUrl'?metric(s[key],'unlinked'):count(s[key]))] :
        [count(s.total),count(s.active),unknown?href(idx({source:name,status:'unassessed'}),count(unknown)):0,s.archived?href(idx({source:name,status:'archived'}),count(s.archived)):count(s.archived),
          metric(s.variants,'variant'),metric(s.conflicts,'conflicts'),metric(s.missingUrl,'unlinked')];
      return row([links,...cells]);
    }).join('');
    return `<p class="meta" role="status">${count(shown.length)} of ${count(state.sources.length)} sources · ${count(sum(shown.map(([,s])=>s.active)))} active records</p>`+
      (shown.length?tableBox('Source coverage',heads,body):'<p>No sources match. Clear the search to see all sources.</p>');
  }
  function sourcePanel() {
    return `<p>Choose a source to browse its records. Bars show the share of active records with a source assessment, including disputed claims. Expand a breakdown for status filters and an original example.</p>
      <div class="query flex">${search('coverage-source','Find a source')}
      ${select('coverage-mode','Show source metrics',[['summary','Record counts'],['gaps','Missing metadata']],'summary')}
      ${select('coverage-sort','Sort sources',[['active','Most active records'],['name','Name A–Z'],['conflicts','Most conflicts'],
      ['missingUrl','Most missing URLs'],['missingAuthors','Most missing authors'],['missingFormal','Most missing formal links']],'active')}</div>
      <div id="coverage-results">${sourceRows()}</div>
      <p class="small">Totals include archived records. Variants, conflicts and metadata gaps count active records only. Gaps can overlap. Some sources omit author credits or formal statements by design. ${docs('SCHEMA','Read column definitions')}</p>`;
  }

  function reconcile(m,delta) {
    const inputs=Object.entries(m.inputs||{});
    const observed=sum(inputs.map(([,n])=>n));
    const active=m.active??m.total;
    const expected=observed-m.duplicates;
    const matches=expected===active && active+(m.archived||0)===m.total;
    const rows=inputs.map(([name,n])=>{
      const declared=m.declared?.[name], diff=n-declared;
      return row([pinnedInput(name,m),count(declared),count(n),(diff>0?'+':'')+count(diff)]);
    }).join('');
    const changes=delta?.changes||[];
    const edits={added:0,archived:0,metadata:0,status:0};
    const examples=[];
    for (const [id,from,to] of changes) {
      if (from==null) edits.added++;
      else if (to==null) edits.archived++;
      else if (from===to) edits.metadata++;
      else edits.status++;
      if (from!==to && examples.length<10) examples.push(row([href(urlFor(id),id),esc(from||'New or restored'),esc(to||'Archived')]));
    }
    const unmatched=[['Statement IDs',m.unmatchedStatements],['Evidence IDs',m.unmatchedEvidence],
      ['Relation IDs',m.unmatchedRelations],['Proof filenames',m.unmatchedProofs]];
    const listing=unmatched.map(([label,ids])=>row([esc(label),count(ids?.length),
      ids?.length?`<details><summary>Sample IDs</summary><code>${esc(ids.slice(0,5).join('\n'))}</code></details>`:'—'])).join('');
    return `<p>${count(observed)} rows across ${count(inputs.length)} inputs, less ${count(m.duplicates)} repeated IDs, yield ${count(expected)} active records. The archive retains ${count(m.archived??0)} additional IDs.
      <span class="badge ${matches?'positive':'amber'}">${matches?'Totals reconcile':'Check totals'}</span></p>
      ${tableBox('Observed input counts',['Input','Declared','Observed','Difference'],rows)}
      <p class="small">Difference is observed minus declared. A dash means no count was supplied. A repeated MathOverflow ID keeps one record and both source paths. ${docs('SOURCES','See import rules')}</p>
      <h3>Unmatched inputs</h3>
      <p>${m.proofFiles==null?'No proof filename inventory was supplied.':
        `${count(m.matchedProofs)} of ${count(m.proofFiles)} proof filenames matched a catalog ID. ${href(idx({evidence:'proof'}),'Browse filename matches')}.`}
        Filenames can refer to intermediate steps. A matching name gives no assurance that a proof is correct.</p>
      ${tableBox('Unmatched input identifiers',['Input type','Unmatched','Examples'],listing)}
      <p class="small">The ${file('manifest.json','manifest')} contains the full lists. ${docs('AUDIT','Run an offline audit')}</p>
      <h3>Latest import</h3>
      ${delta?.revision===m.revision?`<p>${count(edits.status)} status changes · ${count(edits.added)} new or restored · ${count(edits.archived)} archived · ${count(edits.metadata)} metadata updates with unchanged status.</p>
        ${examples.length?`<details><summary>Examples of changed records</summary>${tableBox('Sample transitions',['Record','Before','After'],examples.join(''))}</details>`:''}`:
        '<p>The change journal is unavailable for this revision.</p>'}
      <p>${file('changes.json','Download the change journal')} · ${href(project+'/commits/main/dist/catalog.json.gz','Browse catalog editions')}</p>`;
  }

  function formalRows(query='',group='all',page=0) {
    const f=state.audit;
    const terms=normalize(query).split(' ');
    const all=state.files.filter(item=>(group==='all'||item.kind===group||item.change===group||
      (group==='linkedChanged' && item.kind==='linked' && item.change==='changed')) &&
      terms.every(t=>item.search.includes(t)));
    const pages=Math.max(1,Math.ceil(all.length/pageSize));
    const current=Math.max(0,Math.min(pages-1,page));
    const body=all.slice(current*pageSize,(current+1)*pageSize).map(({path,change,kind,ids})=>{
      const linkTo=(pin,label)=>href(formalRepo+'/blob/'+pin+'/FormalConjectures/'+pathURL(path),label);
      const pathCell=`<code>${esc(path)}</code>${ids.length?`<details><summary>${count(ids.length)} linked ID${ids.length===1?'':'s'}</summary>
          ${ids.map(id=>href(urlFor(id),id)).join('<br>')}</details>`:''}`;
      const label={changed:'Changed',same:'Same content',citedOnly:'Cited only',directOnly:'Direct only'}[change];
      return row([pathCell,kind==='linked'?'Linked':'Unlinked',label,
        change==='directOnly'?'—':linkTo(f.cited.revision,'Cited'),
        change==='citedOnly'?'—':linkTo(f.direct.revision,'Direct')]);
    }).join('');
    const pagesBar=pages>1?`<div class="row pagination"><button data-formal-page="${current-1}" ${current===0?'disabled':''}>Previous</button>
        <span class="small">Page ${current+1} of ${pages}</span><button data-formal-page="${current+1}" ${current+1===pages?'disabled':''}>Next</button></div>`:'';
    return `<p class="meta" id="coverage-file-count" tabindex="-1" role="status">${count(all.length)} matching paths${all.length?' · Showing '+count(current*pageSize+1)+'–'+count(Math.min(all.length,(current+1)*pageSize)):''}</p>`+
      (body?tableBox('Formal Conjectures file audit',['Lean file','Catalog','Comparison','Cited tree','Direct tree'],body)+pagesBar:
        '<p>No files match. Change the comparison or clear the search.</p>');
  }
  function formalPanel(m,f) {
    const auditLinks=!f?docs('FORMAL-INDEX','Reproduce the comparison'):`<p>${file('formal-index.json','Download the path audit')} · ${docs('FORMAL-INDEX','Reproduce the comparison')}</p>`;
    if (!f?.files?.linked || !f.files.unlinked || !f.counts || !validPin(f.cited?.revision) || !validPin(f.direct?.revision) ||
        !f.catalog?.sha256 || f.catalog.sha256!==m.sha256 ||
        f.catalog.revision!==m.revision || f.cited.revision!==m.formalRevision || f.catalog.formalRevision!==m.formalRevision) {
      return '<p>There is no matching Formal Conjectures path audit for this catalog edition. Check the catalog fingerprint and both source revisions before comparing counts.</p>'+auditLinks;
    }
    const c=f.counts;
    const tree=(revision,label)=>href(formalRepo+'/tree/'+revision+'/FormalConjectures',label+' · '+pin(revision));
    const summary=tableBox('Formal paths by source revision',['Source tree','Lean files','Linked','Unlinked','Missing linked paths'],
      row([tree(f.cited.revision,'Cited'),count(c.citedPaths),count(c.linkedCitedPaths),count(c.unlinkedCitedPaths),count(Object.keys(f.missingAtCited||{}).length)])+
      row([tree(f.direct.revision,'Direct'),count(c.directPaths),count(c.linkedDirectPaths),count(c.unlinkedDirectPaths),count(Object.keys(f.missingAtDirect||{}).length)]));
    state.files=[];
    for (const kind of ['linked','unlinked']) {
      for (const change of ['directOnly','changed','citedOnly','same']) {
        for (const path of f.files[kind]?.[change]||[]) {
          const ids=state.paths.get(path)||[];
          state.files.push({path,kind,change,ids,search:normalize([path,...ids].join(' '))});
        }
      }
    }
    const exceptions=['Cited','Direct'].flatMap(tree=>Object.entries(f['missingAt'+tree]||{}).map(([p,ids])=>[tree,p,ids]));
    const missing=f.catalog.withoutFormalLink||[];
    return `<p>${count(c.linkedIds)} active IDs point to ${count(c.linkedPaths)} distinct files in ${href(formalRepo,'Formal Conjectures')}. The cited tree is the catalog’s reference. The direct tree is an independently selected revision from the same repository.</p>
      ${summary}
      <p>${count(c.changedLinkedPaths)} linked paths have different file contents across the two revisions, affecting ${count(c.changedLinkedIds)} IDs. ${count(f.files.unlinked.directOnly?.length)} unlinked paths appear only in the direct tree.</p>
      <p class="small">A changed file may contain only a comment edit. An unlinked file can hold several statements, supporting definitions or tests. These counts measure paths and cannot establish proof status.</p>
      ${exceptions.length||missing.length?`<details><summary>Inspect missing paths and IDs</summary>
        ${exceptions.map(([tree,p,ids])=>`<p>Missing from ${tree.toLowerCase()} tree · ${esc(p)} · ${ids.map(id=>href(urlFor(id),id)).join(' · ')}</p>`).join('')}
        ${missing.length?`<p>Without a Formal Conjectures reference in the main input · ${missing.map(id=>href(urlFor(id),id)).join(' · ')}</p>`:''}</details>`:''}
      <h3>Inspect individual files</h3>
      <div class="query flex">${search('coverage-path','Search paths or linked IDs')}
        ${select('coverage-group','Filter formal paths',[['all','All paths'],['unlinked','Unlinked paths'],['linked','Linked paths'],['directOnly','Direct tree only'],
        ['citedOnly','Cited tree only'],['linkedChanged','Changed linked paths'],['changed','All changed files'],['same','Same content']],'all')}</div>
      <div id="coverage-files">${formalRows()}</div>
      ${auditLinks}<p class="small">${esc(f.source?.credit)} · ${href(f.direct.licenseUrl,f.source?.license||'Source license')}</p>`;
  }

  function references(groups) {
    const body = groups.map(g=>`<details><summary>${esc(g.name)} · ${count(g.records.length)} links</summary>
      <p>${esc(g.scope)} ${href(g.url,'Original collection')} · Checked ${date(g.checked)}</p>
      <p class="small">${esc(g.license)}</p>
      ${entries(g.records.map(r=>`${href(r.url,r.title)}${r.id?' · '+href(urlFor(r.id),'Problem record'):''}<p>${esc(r.note)}</p>`))}</details>`).join('');
    return `<p>These selected publisher, contest and library references are maintained separately. A direct reference adds no extra row to the catalog. ${docs('COLLECTIONS','How links were selected')}</p>`+
      (body||'<p>Direct references are unavailable in this edition.</p>');
  }
  function dataPanel(m, formal) {
    const files=[
      ['catalog.json.gz','Compressed catalog'],['manifest.json','Snapshot manifest'],['changes.json','Change journal'],
      ['reviews.json','Review ledger summary'],['dossiers.json','Research guides'],['research.json','Collaboration history'],
      ['collections.json','Direct references'],['formal-index.json','Formal path audit'],['assignments.json','Research briefs'],['triage.json','Conflict queue']
    ];
    const links=files.filter(([path])=>formal||path!=='formal-index.json').map(([path,label])=>`<a class="btn" download href="${esc(resource(path))}">${icon('download')}${esc(label)}</a>`).join('');
    return `<p>Open the gzip archive as UTF-8 JSON. Match each array in <code>rows</code> to the names in <code>columns</code>. Join other files by the exact, case-sensitive problem ID.</p>
      <div class="flex">${links}<button type="button" class="btn" id="download-credits">${icon('download')}Credit register</button></div>
      <p class="small">The credit download contains the history checked for the displayed edition.</p>
      ${state.base?'<p class="small">The catalog, manifest, change journal, review summary, formal paths, research briefs, conflicts and collaboration history come from the refreshed snapshot. The guides and direct references belong to the bundled edition.</p>':''}
      <p>Compressed catalog SHA-256</p><code>${esc(m.sha256)}</code>
      <p>Use this digest to compare the downloaded bytes with the manifest. Check the source revision before citing a result.</p>
      <p>${docs('API','Use the snapshots or run the optional API')} · ${docs('SCHEMA','Schema reference')} · ${docs('AUDIT','Audit commands')} · ${href(doc('NOTICE.md'),'Attribution and reuse')}</p>
      <details><summary>Source files and fingerprints</summary>
        ${tableBox('Input file hashes',['Pinned input','SHA-256'],Object.entries(m.upstreamFiles||{}).map(([name,hash])=>
        row([pinnedInput(name,m),`<code>${esc(hash)}</code>`])).join(''))}
      </details>`;
  }

  function render(manifest,formalIndex,collections,delta,activeBase='') {
    const m=manifest;
    const base=typeof baseURL!=='undefined' && activeBase===baseURL ? activeBase : '';
    state={...inventory(m),audit:formalIndex,base};
    const revision=validPin(m.revision)?href(upstream+'/tree/'+m.revision,'Left to Solve · '+pin(m.revision)):href(upstream,'Left to Solve');
    const freshness=typeof syncNote==='string'?syncNote:'';
    const timestamp=Number.isFinite(Date.parse(m.synced)) ?
      `<time datetime="${esc(m.synced)}" title="${esc(m.synced)}">${date(m.synced)} · ${new Date(m.synced).toISOString().slice(11,16)} UTC</time>` : date(m.synced);
    const panels=[
      ['sources','Sources','Source coverage',sourcePanel()],
      ['reconcile','Reconciliation','Input reconciliation',reconcile(m,delta)],
      ['formal','Formal paths','Formal Conjectures path audit',formalPanel(m,formalIndex)],
      ['references','Direct references','Original collections',references(collections||[])],
      ['data','Downloads & API','Downloads & API',dataPanel(m,formalIndex)]
    ];
    const view=typeof location==='undefined' ? '' : new URLSearchParams(location.hash.split('?')[1]).get('view');
    const active=panels.some(([id])=>id===view) ? view : 'sources';
    const nav=panels.map(([id,label])=>`<button data-coverage-view="${id}" class="${id===active?'sel':''}" aria-controls="coverage-${id}-panel" aria-pressed="${id===active}">${esc(label)}</button>`).join('');
    const content=panels.map(([id,,label,body])=>`<section class="block" data-coverage-panel="${id}" id="coverage-${id}-panel" ${id===active?'':'hidden'}><h2>${esc(label)}</h2>${body}</section>`).join('');
    return `<div id="coverage-report">${intro('Coverage & provenance',
      'Trace each record to its source, inspect missing metadata and compare the catalog with the original files. Counts include variants and settled results.')}
      <div class="metrics">${text('Active records',count(m.active??m.total))}${text('Collections',count(state.sources.length))}
        ${text('Repeated IDs merged',count(m.duplicates))}${text('Conflicting signals','<a href="triage.html">'+count(m.conflicts)+'</a>')}
        ${text('Archived records',href(idx({status:'archived'}),count(m.archived??0)))}</div>
      <div class="meta"><div>Snapshot · ${timestamp} · ${revision} · ${count(m.total)} records in total</div>
        <div class="flex"><a href="triage.html">Compare conflicts</a> · ${href(project+'/actions/workflows/refresh.yml','Sync runs')} · ${docs('SOURCES','Source notes')} · ${file('catalog.json.gz','Download catalog')}</div></div>
      <p class="small" id="freshness">${esc(freshness)}</p>
      <div class="tabs" role="group" aria-label="Coverage sections">${nav}</div>${content}</div>`;
  }

  function update(e) {
    const root=e.target.closest?.('#coverage-report');
    if (!root || !state) return;
    const get=selector=>root.querySelector(selector);
    if (e.type==='click') {
      const control=e.target.closest('button');
      if (!control) return;
      const panel=control.dataset.coverageView;
      if (panel) {
        if (typeof history!=='undefined' && location.hash.startsWith('#coverage')) {
          history.replaceState(null,'',panel==='sources'?'#coverage':'#coverage?view='+enc(panel));
        }
        for (const b of root.querySelectorAll('[data-coverage-view]')) {
          b.classList.toggle('sel',b===control);
          b.setAttribute('aria-pressed',String(b===control));
        }
        for (const area of root.querySelectorAll('[data-coverage-panel]')) area.hidden=area.dataset.coveragePanel!==panel;
      }
      if (control.dataset.formalPage!==undefined) {
        get('#coverage-files').innerHTML=formalRows(get('#coverage-path').value,get('[name=coverage-group]').value,Number(control.dataset.formalPage));
        get('#coverage-file-count').focus();
      }
      return;
    }
    if (e.type==='change' && e.target.tagName!=='SELECT') return;
    if (e.type==='input' && e.target.tagName!=='INPUT') return;
    if (e.target.id==='coverage-source' || ['coverage-sort','coverage-mode'].includes(e.target.name)) {
      get('#coverage-results').innerHTML=sourceRows(get('#coverage-source').value,get('[name=coverage-sort]').value,get('[name=coverage-mode]').value);
    } else if (e.target.id==='coverage-path' || e.target.name==='coverage-group') {
      get('#coverage-files').innerHTML=formalRows(get('#coverage-path').value,get('[name=coverage-group]').value);
    }
  }
  if (typeof document!=='undefined' && document.addEventListener) for (const type of ['input','change','click']) document.addEventListener(type,update);
  return Object.freeze({render});
})();

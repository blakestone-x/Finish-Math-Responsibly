'use strict';
(() => {
  const {load,latest,norm,pathURL,count,partURL,localCatalog,catalogLinks}=window.FmrArchive;
  const $=id=>document.getElementById(id);
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const n=v=>Number(v).toLocaleString('en-US');
  const date=(t,time=false)=>new Date(t*1000).toLocaleString('en-US',{dateStyle:'medium',...time?{timeStyle:'short'}:{},timeZone:'UTC'})+(time?' UTC':'');
  const root='https://github.com/blakestone-x/math';
  const home='https://github.com/blakestone-x/Finish-Math-Responsibly';
  const query=()=>Object.fromEntries(new URLSearchParams(location.search));
  const url=p=>'math.html?'+new URLSearchParams(Object.entries(p).filter(([,v])=>v!=null));
  const a=(h,t,cls='')=>'<a class="'+cls+'" href="'+esc(h)+'" rel="noreferrer">'+esc(t)+'</a>';
  const fileUrl=path=>url({file:path});
  const groupUrl=folder=>url({folder});
  const fileLink=(file,label='View on GitHub',cls='')=>a(root+'/blob/'+file.rev+'/'+pathURL(file.path),label,cls);
  const short=path=>path.split('/').at(-1);
  const bytes=size=>size<1024?size+' B':size<1048576?Math.ceil(size/1024)+' KB':(size/1048576).toFixed(1)+' MB';
  function docName(f){
    if(f.title)return f.title;
    if(f.ext==='pdf'){
      const text=data.paths.get(f.path.slice(0,-4)+'.tex');
      if(text?.title&&text.title.length<130&&!/[{}\\]/.test(text.title))return text.title;
      const title=data.groups.get(f.folder)?.title;
      if(title&&/^(proof|paper|manuscript|main|result)\.pdf$/i.test(short(f.path)))return title;
      const dir=f.path.split('/').at(-2);
      return (dir?dir.replaceAll('-',' ')+' · ':'')+short(f.path);
    }
    return short(f.path);
  }
  const isProof=f=>f.ext==='tex'||(f.ext==='md'&&/(proof|theorem|manuscript|argument|proposition|lemma)/i.test(short(f.path)));
  const isText=f=>['md','txt','lean','tex'].includes(f.ext);
  const isRecord=f=>f.path.startsWith('notes/')||f.ext==='md';
  const categories=[
    ['projects','Projects'],['changes','Updates'],['pdf','Papers · PDF'],['proof','Proof sources'],
    ['lean','Lean'],['notes','Notes'],['all','All files'],['archived','Archived']
  ];
  const filters={pdf:f=>f.ext==='pdf',proof:isProof,lean:f=>f.ext==='lean',notes:isRecord,
    archived:f=>f.removed,all:()=>true};
  let data,ready=false,paused=false;
  let mode=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';
  try{const stored=JSON.parse(localStorage.getItem('fmr-theme'));if(['dark','light'].includes(stored))mode=stored;}catch{}
  function theme(){ document.documentElement.dataset.theme=mode;$('theme').textContent=mode==='dark'?'Light mode':'Dark mode'; }
  $('theme').onclick=()=>{mode=mode==='dark'?'light':'dark';theme();try{localStorage.setItem('fmr-theme',JSON.stringify(mode));}catch{}};
  theme();
  function header(title,subtitle) {
    $('title').textContent=title;
    $('subtitle').textContent=subtitle;
    document.title=title+' · Finish Math Responsibly';
  }
  function revision(index,label=''){
    const [oid,t]=data.commits[index];
    return a(root+'/commit/'+oid,label+oid.slice(0,9),'ar-code')+' · '+date(t,true);
  }
  function labels(group){
    return group.signals.length?'<p class="ar-signals"><span>In the source</span> '+group.signals.map(esc).join(' · ')+'</p>':'';
  }
  function byline(c){
    if(!c?.related.length)return '';
    return '<section><h2>Related problems</h2><p id="relatedStatus" role="status">Checking problem IDs against the local catalog…</p><div id="relatedLinks" class="ar-stack"></div></section>';
  }
  async function showRelated(c){
    if(!c?.related.length)return;
    const status=$('relatedStatus');
    let catalog=null;
    try{catalog=await localCatalog();}catch{}
    // Navigation or a new archive edition can replace the sidebar during the check.
    if(status!==$('relatedStatus'))return;
    const {state,ids,missing}=catalogLinks(data.meta,c.related,catalog,data.related);
    const notice={
      current:'The archive and local catalog use the same set of problem IDs.',
      different:'This archive used a different set of catalog IDs.',
      legacy:'This older archive has no record of the full catalog ID set.',
      unavailable:'The local catalog could not be checked. Problem links are unavailable.',
      invalid:'The suggestions conflict with the recorded catalog. Problem links are unavailable.'
    };
    let message=notice[state];
    if(missing&&state!=='unavailable')message+=' '+n(missing)+(missing===1?' suggested ID is':' suggested IDs are')+' missing from this catalog.';
    if(ids.length)message+=' Compare the full statements before drawing conclusions.';
    status.textContent=message;
    if(!ids.length)return;
    $('relatedLinks').innerHTML=ids.map(id=>a('./#p/'+encodeURIComponent(id),id,'ar-code')).join('');
    if(state==='current'&&c.related.length===1&&ids.length===1&&!missing){
      $('reviewLinks')?.insertAdjacentHTML('afterbegin',a('submit.html?problem='+encodeURIComponent(ids[0]),'Prepare a review receipt'));
    }
  }
  function fmtNumber(f){
    if(f.removed)return 'Archived';
    return f.ext.length<=8?esc(f.ext.toUpperCase()):'File';
  }
  function row(f) {
    const title=docName(f);
    return '<article class="ar-row"><span class="ar-filetype">'+fmtNumber(f)+'</span><div><h3>'+
      a(fileUrl(f.path),title)+'</h3><p class="ar-code">'+esc(f.path)+'</p></div><div class="ar-end">'+
      date(data.commits[f.latest][1])+'<span>'+bytes(f.size)+'</span>'+'</div></article>';
  }
  function project(c){
    const pdf=c.files.filter(f=>f.ext==='pdf'),lean=c.files.filter(f=>f.ext==='lean');
    const links=[c.entry?a(fileUrl(c.entry),'Read overview'):'',pdf.length?a(url({folder:c.folder,tab:'pdf'}),n(pdf.length)+(pdf.length===1?' PDF':' PDFs')):'',
      lean.length?a(url({folder:c.folder,tab:'lean'}),n(lean.length)+' Lean'):'',a(groupUrl(c.folder),n(c.files.length)+' files')].filter(Boolean);
    return '<article class="ar-project"><div class="ar-date"><span class="ar-code">'+esc(c.folder||'Repository root')+'</span><span>'+date(data.commits[c.latest][1])+'</span></div>'+
      '<h2>'+a(groupUrl(c.folder),c.title)+'</h2>'+(c.summary?'<p class="ar-quote"><span>Source excerpt</span> '+esc(c.summary)+'</p>':'')+
      '<div class="flex ar-quick">'+links.join('')+'</div></article>';
  }
  function update(i) {
    const [oid,,subject]=data.commits[i], changes=data.changes[i];
    const sorted=changes.slice().sort((a,b)=>Number(isText(b.item))-Number(isText(a.item))||Number(b.item.ext==='md')-Number(a.item.ext==='md'));
    const entry=({item,deleted})=>{
      const label=item.path+' at '+oid.slice(0,9);
      let link;
      if(deleted)link=a(root+'/commit/'+oid,'Removed '+item.path+' · View commit '+oid.slice(0,9)+' on GitHub');
      else if(item.versions[item.edits.indexOf(i)])link=a(url({file:item.path,rev:oid}),label);
      else link=a(root+'/blob/'+oid+'/'+pathURL(item.path),label+' on GitHub')+' · Digest unavailable';
      return '<div class="ar-change">'+link+'</div>';
    };
    return '<article class="ar-project"><p class="ar-date">'+revision(i)+'</p><h2>'+a(root+'/commit/'+oid,subject||'Source revision')+'</h2>'+
      sorted.slice(0,3).map(entry).join('')+(sorted.length>3?'<details><summary>'+n(sorted.length-3)+' more files</summary>'+sorted.slice(3).map(entry).join('')+'</details>':'')+'</article>';
  }
  function sidebar(c) {
    if(c) return '<aside class="ar-side">'+(c.entry?'<section><h2>From the authors</h2><p>'+esc(c.summary)+'</p>'+
      labels(c)+a(fileUrl(c.entry),'Read the full entry','btn')+'</section>':'')+byline(c)+
      '<section><h2>Source directory</h2>'+a(root+'/tree/'+data.meta.revision+'/'+pathURL(c.folder),c.folder||'Repository root','ar-code')+'</section></aside>';
    const picks=[
      ['Erdos-616-rank-31/README.md','Erdős #616','Read a partial result and its remaining gap.'],
      ['notes/Math_Proofs_Batch10_correction_2026-11-27.md','A correction to priority','See how a prior paper changed credit for A211417.'],
      ['A000033/README.md','Three ménage sequences','Compare an OEIS conjecture with its Lean formulation.']
    ].filter(([path])=>data.paths.has(path));
    return '<aside class="ar-side"><section><h2>Start reading</h2>'+picks.map(([p,t,s])=>'<div class="ar-choice"><h3>'+a(fileUrl(p),t)+'</h3><p>'+s+'</p></div>').join('')+'</section>'+
      '<section><h2>Source record</h2><div class="ar-stack">'+[['README.md','Project overview'],['SCOREBOARD.md','Research scoreboard'],['RESEARCH_PLAN.md','Research plan']].filter(([p])=>data.paths.has(p)).map(([p,t])=>a(fileUrl(p),t)).join('')+'</div></section></aside>';
  }


  function unavailable(message){
    $('work').innerHTML='<p class="ar-no" role="status">'+(ready?message:
      '<span id="waitingForEdition">Checking the latest edition for this item…</span>')+'</p>';
  }
  function copyButton(button,status,text,confirmation){
    const note=$(status);
    $(button).onclick=async()=>{
      let message=confirmation;
      try{await navigator.clipboard.writeText(text);}catch{message=text;}
      if(note===$(status))note.textContent=message;
    };
  }
  function viewFile(file, requested){
    const pinned=requested!==undefined;
    const pos=file.edits.findIndex(i=>i>=0 && (!pinned || data.commits[i][0]===requested));
    const pin=file.versions[pos];
    if(!pin){
      header('Revision unavailable',file.path);
      unavailable('This edition has no file digest for that edit. '+a(fileUrl(file.path),'Check the file history'));
      return;
    }
    // A current citation can use the repository tip even if this file last changed earlier.
    const commit=data.commits[file.edits[pos]][0];
    const f=pinned?{...file,...pin,rev:commit}:file;
    const c=data.groups.get(f.folder);
    const q=f.path;
    const github=root+'/blob/'+f.rev+'/'+pathURL(q);
    // The indexed title comes from the newest file and might describe another version.
    const title=pinned?short(q):docName(f);
    header(title, pinned?'Pinned edit · '+requested.slice(0,9)+' · '+q:
      f.removed?'Archived source · Removed from main. The last available version is linked below.':q);
    const versions=f.edits.map((i,k)=>{
      const j=count(i),[oid,,subject]=data.commits[j];
      const pin=f.versions[k];
      const view=k===pos?'<strong aria-current="true">Selected version</strong>':
        a(url({file:q,rev:oid}),'Open version '+oid.slice(0,9));
      const detail=i<0?'Deleted at this revision':!pin?
        a(root+'/blob/'+oid+'/'+pathURL(q),'View on GitHub')+' · Digest unavailable':
        view+'<details><summary>SHA-256 · '+n(pin.size)+' bytes</summary><code class="ar-hash">'+esc(pin.sha256)+'</code></details>';
      return '<li><div>'+revision(j)+'</div><p>'+esc(subject)+'</p>'+
        detail+'</li>';
    });
    const nearby=c?.files.filter(x=>x.path!==q&&x.path.slice(0,x.path.lastIndexOf('/')+1)===q.slice(0,q.lastIndexOf('/')+1))
      .filter(x=>isText(x)||x.ext==='pdf').sort((a,b)=>Number(b.ext==='pdf')-Number(a.ext==='pdf')).slice(0,8)||[];
    const read=isText(f)?'<div id="reader"></div>':
      '<section class="ar-asset"><div class="ar-glyph" aria-hidden="true">'+fmtNumber(f)+'</div><div><h2>'+esc(short(q))+'</h2><p>'+
      (f.ext==='pdf'?'Open the manuscript at its exact source revision.':'Inspect this supporting file on GitHub. No program will run here.')+
      '</p><div class="flex">'+fileLink(f,f.ext==='pdf'?'Read PDF on GitHub':'Open file on GitHub','btn primary')+
      (f.ext==='pdf'?'<button id="getPdf">Check PDF digest</button><span role="status" id="pdfStatus"></span>':'')+'</div></div></section>';
    const related=pinned||f.removed?null:c;
    $('work').innerHTML='<div class="ar-trail">'+a('math.html','Research archive')+(c?' / '+a(groupUrl(c.folder),c.folder||'Repository root'):'')+'</div>'+
      '<div class="ar-grid"><div>'+read+
      '<section class="ar-log"><h2>File history</h2><p>Each digest identifies one version of the file. It does not verify the mathematics.</p>'+
      (pinned?a(fileUrl(q),'Return to the last indexed version'):'')+'<ol>'+versions.join('')+'</ol></section></div>'+
      '<aside class="ar-side"><section><h2>How to cite</h2><p>Credit the authors listed in the source. Include the revision and digest with your citation.</p>'+
      '<p class="ar-code">'+bytes(f.size)+' · SHA-256</p><code class="ar-hash">'+f.sha256+'</code><div class="ar-stack">'+
      a(github,'Pinned source')+'<button id="copy" class="btn">Copy reference</button><span role="status" id="copied"></span></div></section>'+
      (nearby.length?'<section><h2>Alongside this file</h2><div class="ar-stack">'+nearby.map(x=>a(fileUrl(x.path),short(x.path))).join('')+'</div></section>':'')+
      byline(related)+'<section><h2>Review and credit</h2><div id="reviewLinks" class="ar-stack">'+
      a(home+'/issues/new?'+new URLSearchParams({template:'correction.yml',source:github,title:'Research archive · '+short(q)}),'Report a correction')+
      a('./#methods','Verification criteria')+'</div>'+
      '<details><summary>Compare statements</summary>'+
      '<p>Independently compare this edit with the original problem statement. Even an exact match grants no approval. '+
      a(home+'/blob/main/docs/SCOPE.md','How to use tools/scope.py')+'</p>'+
      '<p>File path <code class="ar-hash">'+esc(q)+'</code></p>'+
      '<p>Edit commit <code class="ar-hash">'+esc(commit)+'</code></p>'+
      '<div class="ar-stack"><button type="button" id="copyEdit" class="btn">Copy edit JSON</button>'+
      '<code role="status" id="editStatus"></code></div></details></section></aside></div>';
    copyButton('copy','copied',[title, 'blakestone-x/math · '+q, github, 'SHA-256 '+f.sha256].join('\n'),'Reference copied.');
    copyButton('copyEdit','editStatus',JSON.stringify({path:q,commit,sha256:pin.sha256,size:pin.size}),'Edit JSON copied.');
    if($('getPdf'))$('getPdf').onclick=async e=>{
      const button=e.currentTarget, note=$('pdfStatus');
      button.disabled=true;
      note.textContent='Checking file bytes…';
      try {
        const bytes=await window.FmrPaper.pdf({revision:f.rev,path:q,size:f.size,sha256:f.sha256});
        if(!note.isConnected)return;
        const download=document.createElement('a');
        download.download=short(q);
        download.href=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
        download.textContent='Download checked PDF';
        download.className='btn';
        button.replaceWith(download);
        note.textContent='SHA-256 matches the archive. This check covers the file bytes only.';
        const observer=new MutationObserver(()=>{
          if(!download.isConnected){URL.revokeObjectURL(download.href);observer.disconnect();}
        });
        observer.observe($('work'),{childList:true});
      }catch{
        button.disabled=false;
        note.textContent='The PDF could not be checked. See the pinned source for details.';
      }
    };
    if(isText(f))window.FmrPaper.open($('reader'),{revision:f.rev,path:q,size:f.size,sha256:f.sha256});
    showRelated(related);
  }
  function listing(p,c) {
    const selected=c?categories.filter(([id])=>!['projects','changes','archived'].includes(id)):categories;
    const tab=selected.find(([id])=>id===p.tab)?.[0] || (c?'all':'projects');
    const base=c?{folder:c.folder}:{};
    const scope=c?c.files:data.files;
    const views=id=>id==='projects'?data.cards:id==='changes'?data.commits:
      scope.filter(f=>f.removed===(id==='archived')&&filters[id](f));
    const list=views(tab);
    const heading=c?c.title:'Research archive';
    header(heading,c?'Files from '+(c.folder||'the repository root')+' · Last changed '+date(data.commits[c.latest][1]):
      n(data.meta.counts.active)+' files from '+n(data.meta.counts.folders)+' directories. Explore proposed results, code and corrections.');
    const nav=selected.map(([id,t])=>a(url({...base,tab:id,q:p.q||null}),t+'  '+n(views(id).length),id===tab?'selected':'')).join('');
    const link=c?'<div class="ar-trail">'+a('math.html','Research archive')+' / '+esc(c.folder||'Repository root')+'</div>':'';
    $('work').innerHTML=link+'<div class="ar-tools"><label class="search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10.5" cy="10.5" r="7.5"/><path d="M16 16l5 5"/></svg>'+
      '<input id="find" type="search" aria-label="Search research" placeholder="Search titles, files or problem IDs" autocomplete="off" value="'+esc(p.q)+'"></label>'+
      '<select aria-label="Sort research" id="sort"><option value="new">Recently updated</option><option value="name">Title A–Z</option><option value="old">Oldest update</option></select></div>'+
      '<nav aria-label="Archive views" id="views" class="ar-tabs">'+nav+'</nav><div class="ar-grid"><div><div id="result" role="status"></div><div id="listing"></div></div>'+sidebar(c)+'</div>';
    const q=$('find'), sort=$('sort');
    if(['old','name'].includes(p.sort))sort.value=p.sort;
    const pagesize=tab==='projects'||tab==='changes'?12:30;
    function refresh(page=1,replace=true) {
      const terms=norm(q.value).split(' ').filter(Boolean);
      let result;
      const matches=text=>terms.every(term=>text.includes(term));
      if(tab==='changes'){
        result=list.map((_,i)=>i).filter(i=>matches(norm(list[i][0]+' '+list[i][2])+' '+data.changes[i].map(e=>e.item.index).join(' ')));
      } else if(tab==='projects'){
        result=list.filter(g=>matches(g.index) || g.files.some(f=>matches(f.index)));
      } else result=list.filter(f=>matches(f.index) || matches(data.groups.get(f.folder)?.index||''));
      if(sort.value==='old')result.reverse();
      if(sort.value==='name'){
        const key=x=>tab==='changes'?list[x][2]:x.title||x.path;
        result.sort((a,b)=>key(a).localeCompare(key(b)));
      }
      const pages=Math.max(1,Math.ceil(result.length/pagesize));
      page=Math.max(1,Math.min(pages,Number.parseInt(page,10)||1));
      const args={...base,tab,q:q.value||null,sort:sort.value==='new'?null:sort.value,page:page===1?null:page};
      if(replace)history.replaceState(null,'',url(args));
      document.querySelectorAll('#views a').forEach((anchor,i)=>{
        anchor.href=url({...args,tab:selected[i][0],page:null});
        if(selected[i][0]===tab)anchor.setAttribute('aria-current','page');
      });
      const label=tab==='projects'?'group':tab==='changes'?'update':'file';
      $('result').textContent=n(result.length)+' '+label+(result.length===1?'':'s')+(q.value?' matching “'+q.value+'”':'')+(pages>1?' · Page '+n(page)+' of '+n(pages):'');
      const show=tab==='projects'?project:tab==='changes'?update:row;
      const html=result.slice((page-1)*pagesize,page*pagesize).map(show).join('');
      $('listing').innerHTML=(html||'<p class="ar-no">No matches here. '+a(url({tab:'all',q:q.value}),'Search all files')+' or '+a('math.html','reset filters')+'.</p>')+
        '<div class="flex ar-pager">'+(page>1?a(url({...args,page:page-1}),'Previous page','btn'):'')+
        (page<pages?a(url({...args,page:page+1}),'Next page','btn'):'')+'</div>';
    }
    q.oninput=sort.onchange=()=>{paused=true;refresh();};
    refresh(p.page,false);
    const active=$('views').querySelector('[aria-current]');
    if(active)$('views').scrollLeft=Math.max(0,active.offsetLeft-$('views').offsetLeft-14);
    showRelated(c);
  }

  function showEdition(next){
    // A different publishing commit can point to the same index. Preserve the
    // reader, search controls and any pending catalog check in that case.
    const changed=next.meta.sha256!==data?.meta.sha256;
    const republished=next.publisher!==data?.publisher;
    data=next;
    if(changed)$('version').innerHTML=revision(0,'Math source ');
    if(changed||republished){
      $('manifest').href=partURL(data.base,'');
      $('compressed').href=partURL(data.base,'.gz');
      if(data.publisher){
        $('publicationCommit').href=home+'/commit/'+data.publisher;
        $('publicationCommit').textContent='Finish Math Responsibly commit '+data.publisher;
      }
      $('bundled').hidden=!!data.publisher;
      $('pinned').hidden=!data.publisher;
    }
    if(changed||$('waitingForEdition'))render();
  }
  function render(){
    const p=query();
    paused=false;
    if(p.file&&data.paths.has(p.file))viewFile(data.paths.get(p.file),p.rev);
    else if(p.file || (p.folder!==undefined&&!data.groups.has(p.folder))){
      unavailable('No matching item in this edition. '+a('math.html','Browse the archive'));
    }else listing(p,data.groups.get(p.folder));
  }
  addEventListener('popstate',()=>{if(data)render();});
  document.addEventListener('click',e=>{
    const link=e.target.closest('a');
    if(!link || e.button || e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||
       link.origin!==location.origin||link.pathname!==location.pathname||!data)return;
    e.preventDefault();
    history.pushState(null,'',link.href);
    render();scrollTo(0,0);$('content').focus({preventScroll:true});
  });
  function deferUpdate(next,background){
    if(next.meta.sha256===data.meta.sha256||$('waitingForEdition'))return false;
    const {file,rev}=query();
    return paused||document.activeElement?.matches('input,select,button')||
      (background&&(file||scrollY>0||document.activeElement?.matches('a,summary')))||
      (rev===undefined && file && data.paths.has(file) && data.paths.get(file).sha256!==next.paths.get(file)?.sha256);
  }
  async function checkUpdate(background=false){
    try{
      const next=await latest();
      ready=true;
      if(deferUpdate(next,background)){
        if(!$('refresh'))$('sync').innerHTML='A newer edition is available. <button id="refresh">Load updated archive</button>';
        $('refresh').onclick=()=>{showEdition(next);$('sync').textContent='Showing the newer GitHub edition.';};
        return;
      }
      showEdition(next);
      $('sync').textContent='Checked against the public GitHub index. The scheduled import checks main every 15 minutes. GitHub may delay runs.';
    }catch{
      ready=true;
      if(!$('refresh'))$('sync').textContent='Showing the last checked edition. A newer GitHub snapshot could not be confirmed.';
      if($('waitingForEdition'))render();
    }
  }
  async function run(){
    showEdition(await load());
    await checkUpdate();
    // Keep an open archive current without moving someone who is reading.
    const updateIfVisible=()=>{if(!document.hidden)checkUpdate(true);};
    setInterval(updateIfVisible, 15*60*1000);
    document.addEventListener('visibilitychange',updateIfVisible);
  }
  run().catch(()=>{
    $('work').innerHTML='<p class="ar-no">The archive did not load or pass its integrity checks. '+a(root,'Browse the public source')+' or reload to retry.</p>';
    $('sync').textContent='Archive check unavailable.';
  });
})();

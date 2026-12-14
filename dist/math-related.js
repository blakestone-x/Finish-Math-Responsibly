'use strict';
(() => {
  // Keep source submissions searchable and separate from verified evidence.
  const archive=window.FmrArchive;
  const views=new WeakMap(), catalogs=new WeakMap();
  function jump(node,label,args){
    const link=document.createElement('a');
    link.textContent=label;
    link.href='math.html?'+new URLSearchParams(args);
    node.append(link);
  }
  function offer(node,draw){
    if(!node)return;
    const view={};
    views.set(node,view);
    const active=()=>node.isConnected && views.get(node)===view;
    const render=(data,latest)=>{
      if(!active() || view.latest)return;
      view.latest=latest;
      // A new publication can reuse the same validated archive. Keep focused
      // links and the original wrapper captured by any pending catalog check.
      if(view.data && view.data.cards===data.cards && view.data.files===data.files)return;
      view.data=data;
      return draw(data,()=>active() && view.data===data);
    };
    archive.load().then(data=>render(data,false)).catch(()=>{});
    archive.latest().then(data=>render(data,true)).catch(()=>{});
  }
  function displayedCatalog(byId){
    if(!byId)return null;
    // A catalog refresh replaces the map. Share the pending digest only within an edition.
    if(!catalogs.has(byId))catalogs.set(byId,archive.fingerprint(byId).catch(()=>{
      catalogs.delete(byId);
      return null;
    }));
    return catalogs.get(byId);
  }
  function problem(node,id,byId) {
    offer(node,async(data,active)=>{
      const groups=data.related.get(id);
      if(!groups?.length){node.replaceChildren();return;}
      const block=document.createElement('section');block.className='block';
      const h=document.createElement('h2');h.textContent='Related research files';
      const p=document.createElement('p');
      p.setAttribute('role','status');
      p.textContent='Checking archive links against the displayed catalog…';
      block.append(h,p);
      node.replaceChildren(block);
      const catalog=await displayedCatalog(byId);
      if(!active())return;
      const {state,ids}=archive.catalogLinks(data.meta,[id],catalog,data.related);
      if(!ids.includes(id)){
        p.textContent=state==='invalid'?'Archive suggestions conflict with the recorded catalog. Research links are unavailable.':
          'This problem ID could not be confirmed in the displayed catalog. Research links are unavailable.';
        return;
      }
      const notice={
        current:'These folders in blakestone-x/math reference the problem ID.',
        different:'The archive used a different set of catalog IDs. These folders in blakestone-x/math are suggestions.',
        legacy:'This older archive did not record its catalog ID set. These folders in blakestone-x/math are suggestions.'
      };
      p.textContent=notice[state]+' Compare the full statements. The links carry no review decision.';
      for(const c of groups){
        const row=document.createElement('div');row.className='related-folder';
        jump(row,c.title,{folder:c.folder});
        if(c.entry)jump(row,'Read entry',{file:c.entry});
        block.append(row);
      }
    });
  }
  function search(node,query) {
    const terms=archive.norm(query).split(' ').filter(Boolean);
    if(!terms.length||terms.join('').length<2)return;
    const match=text=>terms.every(term=>text.includes(term));
    offer(node,data=>{
      const cards=data.cards.filter(c=>match(c.index)||c.files.some(f=>match(f.index)));
      node.replaceChildren();
      if(!cards.length)return;
      const section=document.createElement('div');section.className='research-match';
      jump(section,'Research archive · '+cards.length+(cards.length===1?' match':' matches'),{q:query});
      if(cards.length<=10)jump(section,cards[0].title,{folder:cards[0].folder});
      node.append(section);
    });
  }
  window.FmrMathRelated={problem,search};
})();

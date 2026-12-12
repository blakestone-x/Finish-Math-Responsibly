'use strict';
(() => {
  // Keep source submissions searchable and separate from verified evidence.
  const archive=window.FmrArchive;
  function jump(node,label,args){
    const link=document.createElement('a');
    link.textContent=label;
    link.href='math.html?'+new URLSearchParams(args);
    node.append(link);
  }
  function offer(node,draw){
    if(!node)return;
    const render=data=>{if(node.isConnected)draw(data);};
    archive.load().then(render).catch(()=>{});
    archive.latest().then(render).catch(()=>{});
  }
  function problem(node,id) {
    offer(node,data=>{
      const groups=data.related.get(id);
      if(!groups?.length){node.replaceChildren();return;}
      const block=document.createElement('section');block.className='block';
      const h=document.createElement('h2');h.textContent='Related research files';
      const p=document.createElement('p');
      p.textContent='These folders in blakestone-x/math reference the problem ID. Check the scope of each claim. The links carry no review decision.';
      block.append(h,p);
      for(const c of groups){
        const row=document.createElement('div');row.className='related-folder';
        jump(row,c.title,{folder:c.folder});
        if(c.entry)jump(row,'Read entry',{file:c.entry});
        block.append(row);
      }
      node.replaceChildren(block);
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

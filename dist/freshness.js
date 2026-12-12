'use strict';
// A catalog update and a review decision have independent publication clocks.
// Keep the last complete edition if the CDN serves an older or partial ledger.
function checkHistory(prior, notes, next, activity, ids) {
  function requireValue(ok) { if (!ok) throw new Error('Incomplete or divergent public history'); }
  const extendsEvents = (a,b) => Array.isArray(b) && a.every((e,i)=>JSON.stringify(e)===JSON.stringify(b[i]));
  requireValue(Array.isArray(next.claims) && Array.isArray(next.verified));
  requireValue(activity.schema === 1 && extendsEvents(notes,activity.events));
  const seen=new Map(), approved=new Set(), disputed=new Set();
  for(const c of next.claims) {
    requireValue(ids.has(c.problem) && c.id && !seen.has(c.id) && c.submission &&
      c.events?.length && Array.isArray(c.events) && c.events[0].id===c.id &&
      c.events[0].problem===c.problem && c.events[0].type==='submit' &&
      c.events.every(e=>e.id===c.id) && Number.isSafeInteger(c.round) && c.round>0);
    seen.set(c.id,c);
    if(c.status==='verified')approved.add(c.problem);
    if(c.status==='contested')disputed.add(c.problem);
  }
  for(const c of prior.claims) {
    const n=seen.get(c.id);
    requireValue(n && n.problem===c.problem && n.submission===c.submission &&
      n.round>=c.round && extendsEvents(c.events,n.events));
  }
  const expected=[...approved].filter(id=>!disputed.has(id)).sort();
  requireValue(JSON.stringify(expected)===JSON.stringify(next.verified));
  return JSON.stringify(prior)!==JSON.stringify(next) || notes.length!==activity.events.length;
}
if(typeof module!=='undefined') module.exports=checkHistory;

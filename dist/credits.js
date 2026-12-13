/* Read-only views of credit.json. Validation of public receipts lives in tools/credit.py. */
(() => {
  'use strict';
  const project = 'https://github.com/blakestone-x/Finish-Math-Responsibly';
  const guide = project + '/blob/main/docs/CREDIT-REGISTRY.md';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch =>
    ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[ch]);
  const enc = value => esc(encodeURIComponent(value));
  const own = (obj, key) => obj && Object.hasOwn(obj, key) ? obj[key] : undefined;
  const named = name => name.toLowerCase() === 'unknown' ? esc(name) :
    `<a href="#person/${enc(name)}">${esc(name)}</a>`;
  function target(id) {
    const title = typeof byId !== 'undefined' && byId?.get(id)?.title;
    return `<a href="#p/${enc(id)}">${esc(title || id)}</a>`;
  }
  function external(url, label) {
    try {
      const link = new URL(url);
      if (link.protocol === 'https:' && link.hostname && !link.username && !link.password) {
        return `<a href="${esc(link.href)}" rel="noreferrer">${esc(label)}</a>`;
      }
    } catch { /* Keep a failed citation as plain text. */ }
    return esc(label);
  }
  const role = key => own({ai_tool:'AI tool', other:'Contribution'}, key) ||
    esc(key.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase()));
  const basis = e => own({primary:'Primary source', secondary:'Historical account',
    attestation:'Public attestation', discussion:'Discussion'}, e.basis) || 'Source';
  const date = e => e.date === 'unknown' ? 'Date unknown' : esc(e.date);
  const eventNames = {record:'Attribution recorded', correct:'Credit corrected',
    dispute:'Credit challenged', uphold:'Decision upheld', withdraw:'Credit withdrawn'};
  let register;

  // Verify the fields used by these views before drawing any attributions.
  const text = value => typeof value === 'string' && !/[\uD800-\uDFFF]/u.test(value);
  function displayable(e) {
    if (!e || !['id','problem','type','basis','date','recorded','evidence','note'].every(k => text(e[k])) ||
        !own(eventNames, e.type) || (e.artifact_sha256 != null && !text(e.artifact_sha256))) return false;
    if (e.contributions !== undefined && (!Array.isArray(e.contributions) ||
        !e.contributions.every(c => c && ['name','role','contribution','source'].every(k => text(c[k]))))) return false;
    return e.approvals === undefined || (Array.isArray(e.approvals) &&
      e.approvals.every(v => v && Number.isSafeInteger(v.actor_id) && text(v.url) && text(v.reasons)));
  }

  async function load() {
    try {
      const response = await fetch('credit.json', {credentials:'omit', referrerPolicy:'no-referrer',
        signal:globalThis.AbortSignal?.timeout?.(10000)});
      if (!response.ok) throw new Error('Credit register unavailable');
      const data = await response.json();
      if (data?.schema !== 1 || !Array.isArray(data.events) || !data.events.every(displayable) ||
          ![data.records, data.byProblem, data.byContributor].every(x =>
            x && typeof x === 'object' && !Array.isArray(x))) throw new Error('Invalid credit register');
      register = data;
      return true;
    } catch {
      register = null;
      return false;
    }
  }

  function histories(index, key) {
    const ids = own(register?.[index], key);
    if (!Array.isArray(ids)) return [];
    const results = [];
    for (const id of ids) {
      if (!text(id)) continue;
      const record = own(register.records, id);
      if (!Array.isArray(record?.history) || !record.history.length ||
          !['documented','disputed','withdrawn'].includes(record.status)) continue;
      const events = record.history.map(i => Number.isInteger(i) && register.events[i]);
      const first = events[0];
      if (first?.id !== id || first.type !== 'record' ||
          !events.every((e,i) => e && e.problem === first.problem && (!i || e.previous === events[i-1].id))) continue;
      const current = Number.isInteger(record.current) ? register.events[record.current] : null;
      if (current ? !events.includes(current) || !current.contributions?.length || record.status === 'withdrawn'
                  : record.status === 'documented') continue;
      if (index === 'byProblem' ? first.problem !== key :
          !events.some(e => e.contributions?.some(c => c.name === key))) continue;
      results.push({events, current, status:record.status, problem:first.problem});
    }
    return results.sort((a,b) => a.events[0].date.localeCompare(b.events[0].date, 'en'));
  }

  // Adjacent coauthors often share one description. Keep their published order.
  function contributions(event) {
    const groups = [];
    for (const c of event.contributions || []) {
      const last = groups.at(-1);
      if (last && last.role === c.role && last.contribution === c.contribution && last.source === c.source) {
        last.names.push(c.name);
      } else {
        groups.push({...c, names:[c.name]});
      }
    }
    return groups.map(g => `<p><b>${role(g.role)}</b> · ${g.names.map(named).join(' · ')}<br>${esc(g.contribution)}</p>`).join('');
  }
  function description(event) {
    const citations = new Map();
    for (const c of event.contributions || []) {
      if (!citations.has(c.source)) citations.set(c.source, new Set());
      citations.get(c.source).add(c.name);
    }
    const votes = Array.isArray(event.approvals) ? event.approvals : [];
    return `<p>${esc(event.note)}</p>` +
      [...citations].map(([label,names]) => `<p class="small">${citations.size > 1 ?
        [...names].map(named).join(' · ') + ' · ' : ''}${esc(label)}</p>`).join('') +
      (event.artifact_sha256 ? `<p class="small">Artifact SHA-256<br><code>${esc(event.artifact_sha256)}</code></p>` : '') +
      votes.map(v => `<p>${external(v.url, 'Decision by account ' + v.actor_id)} · ${esc(v.reasons)}</p>`).join('') +
      `<p class="small">Registered ${esc(event.recorded)} · <code>${esc(event.id)}</code></p>`;
  }
  function flag(item, name) {
    if (item.status === 'withdrawn') return '<span class="badge negative">Credit withdrawn</span>';
    if (item.status === 'disputed') return '<span class="badge amber">Credit disputed</span>';
    if (name && !item.current.contributions.some(c => c.name === name))
      return '<span class="badge amber">Earlier attribution</span>';
    return item.current.type === 'correct' ? '<span class="badge blue">Corrected</span>' : '';
  }
  function card(item, name) {
    const {current, events, status, problem} = item;
    const latest = events.at(-1);
    const visible = status === 'documented' ? current : latest;
    const history = events.length === 1 ? description(visible) :
      `<ol class="timeline">${events.map(e => `<li><time>${date(e)}</time>
        <h3>${own(eventNames,e.type)}</h3>${contributions(e)}${external(e.evidence,basis(e))}${description(e)}</li>`).join('')}</ol>`;
    const correction = project + '/issues/new?template=correction.yml&problem=' + encodeURIComponent(problem)
      + '&source=' + encodeURIComponent(visible.evidence) + '&evidence=' + encodeURIComponent('Credit event ' + latest.id);
    return `<div>${name ? '<h3>' + target(problem) + '</h3>' : ''}
      <div class="flex small">${flag(item,name)}<b>${date(visible)}</b> · ${external(visible.evidence,basis(visible))}</div>
      ${status === 'documented' ? contributions(current) : '<p>' + esc(latest.note) + '</p>'}
      <details><summary>${events.length === 1 ? 'Citation and context' : 'Credit history · ' + events.length + ' events'}</summary>
      ${history}<p class="small">${external(correction, 'Request a correction')}</p></details></div>`;
  }
  function section(items, name) {
    if (!items.length) return '';
    return `<section class="block"><h2>${name ? 'Attribution history' : 'Contributors and sources'}</h2>
      <p class="small">Selected public attributions. Dates describe the cited work and do not establish priority.</p>
      <div class="entries">${items.map(item => card(item,name)).join('')}</div>
      <div class="flex small"><a href="#credits">Contributor directory</a> · ${external(guide, 'How credit works')}</div></section>`;
  }
  const problem = id => section(histories('byProblem', id));
  const person = name => section(histories('byContributor', name), name);

  function directory() {
    if (!register) return '<section class="block"><h2>Contributor directory unavailable</h2><p>Reload this page to try again or open the <a href="credit.json">credit register</a>.</p></section>';
    const groups = new Map();
    for (const name of Object.keys(register.byContributor).sort((a,b) => a.localeCompare(b,'en'))) {
      const items = histories('byContributor', name);
      if (!items.length) continue;
      const initial = [...name.normalize('NFD')][0]?.toUpperCase() || '…';
      if (!groups.has(initial)) groups.set(initial, []);
      const links = items.map(item => {
        const roles = new Set(item.current?.contributions.filter(c => c.name === name).map(c => role(c.role)));
        const detail = item.status === 'documented' && roles.size ? ' · ' + [...roles].join(', ') : '';
        return `${date(item.events[0])} · ${target(item.problem)}${detail} ${flag(item, name)}`;
      });
      groups.get(initial).push(`<li><b>${named(name)}</b><div class="small">${links.join('<br>')}</div></li>`);
    }
    const list = [...groups].map(([letter, rows]) =>
      `<div><h3>${esc(letter)}</h3><ul>${rows.join('')}</ul></div>`).join('');
    return `<section class="block"><h2>Names and contributions</h2>
      <p>Choose a name to see its full credit history, including corrections. Names can refer to different people, groups or tools.</p>
      <div class="flex small"><a href="credit.json">Download credit register</a> · ${external(guide,'How credit works')}</div>
      ${list ? '<div class="entries">' + list + '</div>' : '<p>No named contributions are listed yet.</p>'}</section>`;
  }

  window.FmrCredit = {load, problem, person, directory,
    get snapshot() { return register; },
    histories: id => histories('byProblem', id),
    names: id => !own(register?.byProblem,id) ? '' : histories('byProblem', id)
      .flatMap(h => h.current?.contributions.map(c => c.name) || []).join(' ')
  };
})();

'use strict';

// A read-only view of three distinct sources. The example never enters the
// claim queue, verified count, account pages, issue links or receipt builder.
window.FmrReview = (() => {
  const states = {
    submitted: ['Submitted', 'blue'], in_review: ['In review', 'amber'],
    challenged: ['Challenged', 'negative'], contested: ['Contested', 'negative'],
    verified: ['Verified', 'positive'], reviewed: ['Reviewed', 'purple'],
    withdrawn: ['Withdrawn', ''], retracted: ['Retracted', 'negative']
  };
  const steps = {
    submit: 'Submit', statement: 'Statement', proof: 'Argument', challenge: 'Challenge',
    reopen: 'Reopen', withdraw: 'Withdraw', retract: 'Retract'
  };
  const awaiting = c => ['submitted', 'in_review'].includes(c.status);
  const disputed = c => ['challenged', 'contested'].includes(c.status);
  const terminal = c => ['withdrawn', 'retracted'].includes(c.status);
  const newest = (a, b) => String(b.updated || b.at).localeCompare(String(a.updated || a.at));
  const count = (n, one, many) => num(n) + ' ' + (n === 1 ? one : many);
  const actor = name => href('#person/' + enc(name), '@' + name);
  function account(name, id) {
    return actor(name) + (Number.isSafeInteger(id) && id > 0 ? ' (GitHub ID ' + id + ')' : ' (ID unavailable)');
  }
  function personList(names, first) {
    if (!names?.length) return 'None listed';
    return names.map(name => {
      const key = name.toLowerCase();
      const id = key === first.actor.toLowerCase() ? first.actor_id :
        Object.hasOwn(first.excluded_ids || {}, key) ? first.excluded_ids[key] : null;
      return account(name, id);
    }).join(', ');
  }

  function status(value) {
    const [name, color] = Object.hasOwn(states, value) ? states[value] : ['Unknown', ''];
    return `<span class="badge ${color}">${name}</span>`;
  }

  function builder(type, label, claim, cls = '') {
    const params = new URLSearchParams({type});
    if (claim) params.set('claim', claim.id);
    return `<a class="${cls}" href="submit.html?${esc(params)}">${esc(label)}</a>`;
  }

  function actions(claim) {
    if (terminal(claim)) return '<p class="small">This claim is closed. A new version needs a new claim.</p>';
    const links = [];
    if (awaiting(claim)) {
      if (!claim.approvals.statement) links.push(builder('statement', 'Review statement', claim, 'btn'));
      if (!claim.approvals.proof) links.push(builder('proof', 'Review argument', claim, 'btn'));
    }
    if (claim.status === 'challenged') links.push(builder('reopen', 'Author response', claim, 'btn'));
    links.push(builder('challenge', 'Challenge', claim));
    if (Object.keys(claim.approvals).length === 2) links.push(builder('retract', 'Retraction', claim));
    else links.push(builder('withdraw', 'Withdrawal', claim));
    return `<div class="flex">${links.join('')}</div>`;
  }

  function history(claim) {
    const first = claim.events[0];
    const log = claim.events.map(e => {
      const details = [e.notes, e.method && 'Method · ' + e.method, e.novelty && 'Novelty · ' + e.novelty,
        e.prior_work, 'AI assistance · ' + e.ai].filter(Boolean);
      return `<li><time datetime="${esc(e.at)}">${esc(e.at)}</time>
        <h3>${esc(steps[e.type])} · ${account(e.actor, e.actor_id)}</h3>
        <p class="small">Round ${esc(e.round)} · ${href(e.url, 'GitHub receipt')}
          ${e.evidence ? ' · ' + href(e.evidence, 'Full report') : ''}</p>
        ${details.map(text => '<p>' + esc(text) + '</p>').join('')}</li>`;
    });
    return `<details><summary>Files, credits and ${count(log.length, 'receipt', 'receipts')}</summary>
      <p>${esc(claim.credits)}</p>
      <p class="small">Participants · ${personList(claim.participants, first)}<br>
        Declared conflicts · ${personList(claim.conflicts, first)}</p>
      <p class="small">These accounts cannot approve the claim. The ledger records their GitHub IDs at intake. Account IDs sit outside the submission digest.</p>
      <span class="labels">Submission SHA-256</span><code>${esc(claim.submission)}</code>
      <span class="labels">${href(claim.statement, 'Statement')} · SHA-256</span><code>${esc(claim.statement_sha256)}</code>
      <span class="labels">${href(claim.artifact, 'Artifact')} · SHA-256</span><code>${esc(claim.artifact_sha256)}</code>
      <ol class="timeline">${log.join('')}</ol></details>`;
  }

  function claimRow(claim) {
    const approvals = claim.approvals;
    const none = awaiting(claim) ? 'Reviewer needed' : 'No approval';
    // Replay lowercases the role map. Preserve the spelling of the original
    // login when linking to the contributor’s case-sensitive activity page.
    const reviewer = type => {
      if (!approvals[type]) return none;
      const event = claim.events.find(e => e.type === type && e.round === claim.round);
      return actor(event?.actor || approvals[type]);
    };
    const issueURL = project + '/issues/' + enc(claim.id.slice(4));
    const caution = claim.status === 'contested' ? 'Opposite conclusions received approvals for the same statement. Compare both arguments.' :
      claim.status === 'challenged' ? 'Verification is suspended. Check the objection and the author’s response.' : '';
    return `<div class="meta"><div class="flex">${status(claim.status)} ${href(issueURL, claim.id)}
      <span>Round ${esc(claim.round)}</span></div><span>Updated ${fmt(claim.updated)}</span></div>
      <h3>${href(urlFor(claim.problem), claim.title)}</h3>
      <p class="small">${esc(claim.problem)} · ${esc(claim.kind)} · Submitted by ${actor(claim.author)}</p>
      ${caution ? '<p>' + caution + '</p>' : ''}
      <p>Statement · ${reviewer('statement')}<br>
        Argument · ${reviewer('proof')}</p>
      ${history(claim)}${actions(claim)}`;
  }

  function researchRow(event, closed) {
    const active = event.kind === 'request' && !closed.has(event.url);
    const offer = new URLSearchParams({template: 'research.yml', problem: event.problem, kind: 'offer', parent: event.url});
    return `<div class="flex"><span class="badge ${active ? 'blue' : ''}">${active ? 'Open request' :
      closed.has(event.url) ? esc(event.kind) + ' · closed' : esc(event.kind)}</span>
      ${href(urlFor(event.problem), event.problem)}</div>
      <p>${esc(event.summary)}</p>
      <p class="small">${actor(event.actor)} · ${esc(event.role)} · ${fmt(event.at)}</p>
      <div class="flex small">${href(event.url, 'Research issue')}
        ${event.evidence ? href(event.evidence, 'Evidence') : ''}
        ${event.parent ? href(event.parent, 'Earlier issue') : ''}
        ${active ? href(project + '/issues/new?' + offer, 'Offer help') : ''}</div>`;
  }

  // Keep long histories navigable without changing the index filters or hash.
  function queue(name, groups, row, handlers) {
    const size = 6;
    const options = groups.map(([label, items], i) =>
      `<option value="${i}">${esc(label)} (${num(items.length)})</option>`).join('');
    const page = (items, at) => items.length ? entries(items.slice(at, at + size).map(row)) :
      '<p>No entries match this filter.</p>';
    const initial = groups[0][1];
    const range = (items, at) => items.length ?
      `${num(at + 1)}–${num(Math.min(at + size, items.length))} of ${num(items.length)}` : '0 entries';
    handlers.push(root => {
      const section = root.querySelector('[data-list="' + name + '"]');
      const choice = section.querySelector('select');
      const prev = section.querySelector('[data-back]');
      const next = section.querySelector('[data-forward]');
      let at = 0;
      function update(offset) {
        const items = groups[Number(choice.value)][1];
        at = offset;
        section.querySelector('[data-rows]').innerHTML = page(items, at);
        section.querySelector('[role="status"]').textContent = range(items, at);
        prev.disabled = !at;
        next.disabled = at + size >= items.length;
        section.querySelector('[data-pagination]').hidden = items.length <= size;
      }
      choice.onchange = () => update(0);
      const move = change => {
        update(at + change);
        choice.focus();
      };
      prev.onclick = () => move(-size);
      next.onclick = () => move(size);
    });
    return `<div data-list="${name}"><div class="meta">
      <span class="select"><select aria-label="Filter ${name}">${options}</select>${icon('down')}</span>
      <span role="status">${range(initial, 0)}</span></div>
      <div data-rows>${page(initial, 0)}</div>
      <div data-pagination ${initial.length <= size ? 'hidden' : ''}>
        <div class="flex pagination"><button type="button" data-back disabled>Previous</button>
          <button type="button" data-forward>Next</button></div></div>
      </div>`;
  }

  function localClaims(ledger, handlers) {
    if (!Array.isArray(ledger?.claims)) return '<p>The local ledger is unavailable. Check the published repository before reviewing.</p>';
    const claims = [...ledger.claims].sort(newest);
    const issues = href(project + '/issues?q=' + enc('is:issue is:open "[Claim]" in:title'), 'Find open claim issues');
    if (!claims.length) return `<p>No claims have entered this review snapshot. A new submission may still be waiting on GitHub.</p>
      <div class="flex">${issues}${href(issue('proof'), 'Open a claim issue')}</div>`;
    const waiting = claims.filter(awaiting);
    const contested = claims.filter(disputed);
    const groups = [
      ['All claims', claims], ['Awaiting review', waiting], ['Objections', contested],
      ['Reviewed or verified', claims.filter(c => ['reviewed', 'verified'].includes(c.status))],
      ['Closed', claims.filter(terminal)]
    ];
    return `<div class="metrics">${[[waiting.length, 'Awaiting review'], [contested.length, 'Disputed claims'],
      [ledger.verified.length, 'Verified problems']].map(([n, label]) =>
      `<div><div class="kpi">${num(n)}</div><span class="small">${label}</span></div>`).join('')}</div>
      ${queue('claims', groups, claimRow, handlers)}
      <p class="small">${issues} for activity after this snapshot.</p>`;
  }

  function research(events, handlers) {
    const records = Array.isArray(events) ? events : events?.events;
    const links = `<div class="flex">${href(issue('research'), 'Share research', 'btn')}
      ${href(doc('docs/API.md#record-collaboration'), 'How to record an update')}</div>`;
    if (!Array.isArray(records)) return '<p>The research registry is unavailable.</p>' + links;
    if (!records.length) return `<p>No research notes have been recorded here yet. Share an unsuccessful approach, a precise obstacle or a request for help. These notes carry no approval or priority.</p>${links}`;
    const closed = new Set(records.filter(e => e.kind === 'close').map(e => e.parent));
    const all = [...records].sort(newest);
    const groups = [
      ['All activities', all],
      ['Open requests', all.filter(e => e.kind === 'request' && !closed.has(e.url))],
      ['Attempts and gaps', all.filter(e => ['attempt', 'obstacle', 'partial'].includes(e.kind))],
      ['Updates and closures', all.filter(e => ['update', 'close'].includes(e.kind))]
    ];
    return `<p>Research notes document work in progress. They carry no approval or priority.</p>
      ${queue('research', groups, e => researchRow(e, closed), handlers)}${links}`;
  }

  function frame(step, index, total) {
    const approvals = step.approvals;
    const answer = step.event.type === 'reopen'
      ? `The response cites round ${esc(step.event.round)}. The next reviews must cite round ${esc(step.round)}.`
      : step.verified ? 'This example meets the two-review rule. It contributes zero real results.' :
        step.event.type === 'challenge' ? 'The two earlier approvals remain visible while the objection is open.' : '';
    return `<div class="meta">
        <span>Step ${index + 1} of ${total} · Round ${esc(step.round)}</span>
        <div class="flex">${status(step.status)} <span>${Object.keys(approvals).length} of 2 approvals</span></div>
      </div>
      <h3>${esc(step.title)}</h3><p>${esc(step.explanation)}</p>
      ${answer ? '<p class="small">' + answer + '</p>' : ''}
      <p class="small">Statement · ${esc(approvals.statement || 'Pending')}<br>
        Argument · ${esc(approvals.proof || 'Pending')}</p>`;
  }

  function walkthrough(walk, handlers) {
    const sequence = walk?.steps;
    const guide = href(doc('docs/QA.md'), 'Reproduce this example');
    if (walk?.fixture !== true || !Array.isArray(sequence) || !sequence.length ||
        !sequence.every(s => s?.approvals && s.event && Object.hasOwn(steps, s.event.type))) {
      return '';
    }
    const controls = sequence.map((step, i) =>
      `<button type="button" data-step="${i}" aria-controls="review-stage" aria-pressed="${!i}"
         class="${i ? '' : 'sel'}">${i + 1}. ${steps[step.event.type]}</button>`).join('');
    const json = i => esc(JSON.stringify(sequence[i].event, null, 2));
    handlers.push(root => {
      const tabs = [...root.querySelectorAll('[data-step]')];
      const prev = root.querySelector('[data-walk-prev]');
      const next = root.querySelector('[data-walk-next]');
      const stage = root.querySelector('#review-stage');
      let at = 0;
      function show(index) {
        at = index;
        tabs.forEach((button, i) => {
          button.classList.toggle('sel', i === at);
          button.setAttribute('aria-pressed', String(i === at));
        });
        prev.disabled = !at;
        next.textContent = at === sequence.length - 1 ? 'Start again' : 'Next step';
        stage.innerHTML = frame(sequence[at], at, sequence.length);
        root.querySelector('[data-example-json]').textContent = JSON.stringify(sequence[at].event, null, 2);
        const strip = tabs[at].parentElement;
        const selected = tabs[at].getBoundingClientRect();
        const bounds = strip.getBoundingClientRect();
        if (selected.left < bounds.left) strip.scrollLeft += selected.left - bounds.left;
        if (selected.right > bounds.right) strip.scrollLeft += selected.right - bounds.right;
      }
      tabs.forEach((button, i) => {
        button.onclick = () => show(i);
        button.onkeydown = e => {
          if (e.altKey || e.ctrlKey || e.metaKey) return;
          const last = tabs.length - 1;
          const keys = {ArrowLeft: i ? i - 1 : last, ArrowRight: i === last ? 0 : i + 1, Home: 0, End: last};
          if (!Object.hasOwn(keys, e.key)) return;
          e.preventDefault();
          show(keys[e.key]);
          tabs[at].focus({preventScroll: true});
        };
      });
      prev.onclick = () => {
        if (at) show(at - 1);
        if (!at) tabs[0].focus({preventScroll: true});
      };
      next.onclick = () => show((at + 1) % sequence.length);
      root.querySelector('[data-try]').onclick = () => {
        const heading = root.querySelector('#review-example');
        heading.focus({preventScroll: true});
        heading.scrollIntoView({block: 'start'});
      };
    });
    return `<p class="small"><span class="badge purple">Synthetic example</span> The people and claims are fictional. Nothing here enters the public ledger.</p>
      <div class="tabs" role="group" aria-label="Example review steps">${controls}</div>
      <div id="review-stage" aria-live="polite" aria-atomic="true">${frame(sequence[0], 0, sequence.length)}</div>
      <div class="row pagination">
        <button type="button" data-walk-prev aria-controls="review-stage" disabled>Previous step</button>
        <button type="button" class="primary" data-walk-next aria-controls="review-stage">${sequence.length > 1 ? 'Next step' : 'Start again'}</button>
      </div>
      <details><summary>Inspect the example event</summary>
        <p class="small">These invented values demonstrate the format. Never post them as a receipt.</p>
        <pre data-example-json tabindex="0">${json(0)}</pre>${guide}
      </details>`;
  }

  function reports() {
    const catalog = typeof records !== 'undefined' && Array.isArray(records) ? records : [];
    const conflicts = [];
    const flags = [];
    const solutions = [];
    for (const row of catalog) {
      if (!row.archived && row.conflicts?.length) conflicts.push(row);
      if (!row.archived && ['flagged', 'pending', 'claimed'].includes(row.status)) flags.push(row);
      if (!row.archived && row.date && ['reported', 'known'].includes(row.status)) solutions.push(row);
    }
    const recent = (title, rows, detail) => {
      if (!rows.length) return '';
      const samples = rows.sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 4);
      return `<details><summary>${title}</summary>${entries(samples.map(row =>
        href(urlFor(row.id), row.title) + '<p class="small">' + detail(row) + '</p>'))}</details>`;
    };
    const source = r => esc(r.source) + ' · ' + esc(r.status) + (r.date ? ' · ' + esc(r.date) : '');
    return block('Imported source reports', `<p>An imported classification alone never counts as a local review. Compare the original evidence before relying on a status.</p>
      <div class="flex">
        ${href('#index?tab=review', 'Source flags and claims' + (catalog.length ? ' · ' + num(flags.length) : ''), 'btn')}
        <a class="btn" href="triage.html">Compare conflicting sources${catalog.length?' · '+num(conflicts.length):''}</a>
      </div>
      ${recent('Conflicting assessments', conflicts, r => r.conflicts.map(esc).join(' · '))}
      ${recent('Statements and claims to check', flags, source)}
      ${recent('Recent solution reports', solutions, source)}`);
  }

  function guidance() {
    return block('Two independent checks', `<h3>Statement and prior work</h3>
        <p>Compare the exact hypotheses, quantifiers and exceptions with the source. Document a dated search for earlier work. Mark novelty uncertain if evidence is incomplete.</p>
        ${builder('statement', 'Prepare a statement review', null, 'btn')}
        <h3>Argument</h3>
        <p>A different person checks every deduction and counterexample. For machine checks, compare the target and reproduce the result with pinned tools.</p>
        ${builder('proof', 'Prepare an argument review', null, 'btn')}
        <p>Both reviewers must be independent humans. Disclose AI assistance and step aside if you have a conflict.</p>
        <h3>Who can approve?</h3>
        <p>Participants and declared conflicts cannot approve, even under a new login. The ledger checks GitHub account IDs as well as names. A steward still has to check for shared interests and alternate accounts.</p>
        <p>Only a proof or disproof with both approvals and a finding of new work can count as verified. A formalization or partial result can earn reviewed status.</p>`) +
      block('Found a problem?', `<p>Anyone can raise a specific objection. A recorded challenge suspends verification. The author can answer on the same files and start a fresh round.</p>
        <div class="flex">${builder('challenge', 'Prepare a challenge', null, 'btn')}
          ${href(issue('correction'), 'Report a correction')}</div>`) +
      block('Record a receipt', `<p>Publish the report first. Post the exact generated comment on the original claim issue. Copy its permalink and follow the recording instructions to propose a ledger entry.</p>
        <p>${href(doc('docs/RECEIPTS.md'), 'Receipt instructions')}<br>
        ${href(doc('docs/REVIEWS.md'), 'Review rules')}<br>
        ${href(doc('docs/ATTRIBUTION.md'), 'Attribution and priority')}<br>
        ${href(doc('ledger/events.jsonl'), 'Public event ledger')}<br>
        ${href(issue('appeal'), 'File an appeal')}</p>`);
  }

  let bindings = [];

  function render(ledger, events, walk) {
    const handlers = [];
    const claims = localClaims(ledger, handlers);
    const example = walkthrough(walk, handlers);
    const activity = block('Research activity', research(events, handlers));
    const hasActivity = (Array.isArray(events) ? events : events?.events)?.length;
    bindings = handlers;
    return `<div id="review">
      <section class="intro">
        <h1>Review ledger</h1>
        <p id="freshness" class="small" role="status">${typeof syncNote==='string'?esc(syncNote):''}</p>
        <p class="review-status small"><span role="status" aria-atomic="true">Checking for receipts awaiting publication…</span> <a href="https://github.com/blakestone-x/Finish-Math-Responsibly/blob/main/ledger/events.jsonl" rel="noreferrer">Public ledger</a></p>
        <p>Follow claims through independent checks, objections and corrections. Prepare a receipt here and post it yourself on GitHub.</p>
        <div class="flex">
          ${builder('submit', 'Prepare a submission', null, 'btn primary')}
          ${example ? '<button type="button" data-try>Try the walkthrough</button>' : ''}
          ${ledger?.verified?.length ? href('#index?evidence=verified', 'Verified problems') : href('#methods', 'Evidence standards')}
        </div>
      </section>
      <div class="layout"><div>
        ${block('Local review queue', claims)}
        ${hasActivity ? activity : ''}
        <section class="block"><h2 id="review-example" tabindex="-1">How a review works</h2>
          ${example || '<p>The synthetic walkthrough is unavailable. ' + href(doc('docs/QA.md'), 'Reproduce the offline example') + '.</p>'}</section>
        ${hasActivity ? '' : activity}
        ${reports()}
        <div class="flex small">${href('#review', 'Back to reviews')} · ${hasActivity || ledger?.claims?.length
          ? href('#index?evidence=local', 'Problems with local activity') : href('#index', 'Browse problems')}</div>
      </div><aside class="aside">${guidance()}</aside></div>
    </div>`;
  }

  function bind() {
    const root = document.getElementById('review');
    if (root) bindings.forEach(attach => attach(root));
  }

  return {render, bind};
})();

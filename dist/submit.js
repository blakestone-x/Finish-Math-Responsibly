'use strict';

// Browser and Node use the same FMR v1 encoder. Only the GitHub recorder
// supplies identity metadata. It must never appear in a draft payload.
const receipts = (() => {
  const repo = 'https://github.com/blakestone-x/Finish-Math-Responsibly';
  const common = ['type', 'id', 'actor', 'round', 'ai', 'statement_sha256', 'artifact_sha256'];
  const follow = ['submission', 'evidence', 'notes'];
  const review = [...follow, 'human', 'independent'];
  const fields = {
    submit: ['problem', 'kind', 'title', 'credits', 'statement', 'artifact', 'participants', 'conflicts'],
    statement: [...review, 'novelty', 'prior_work'],
    proof: [...review, 'method'],
    challenge: follow, reopen: follow, withdraw: follow, retract: follow
  };
  const roles = [
    'proposer', 'prior_work', 'proof', 'counterexample', 'key_idea', 'partial_result', 'computation',
    'exposition', 'translation', 'formalization', 'target', 'statement_review', 'proof_review',
    'replication', 'gap_report', 'correction', 'curation', 'software', 'archive', 'ai_tool', 'operator', 'other'
  ];
  const login = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/i;
  const hash = /^[a-f0-9]{64}$/;
  const names = {
    id: 'Original claim ID', ai: 'AI assistance', prior_work: 'Prior work and dated search',
    notes: 'Findings and reasons', actor: 'GitHub login', problem: 'Catalog problem ID',
    title: 'Claim title', kind: 'Result type', novelty: 'Novelty assessment', method: 'Review method',
    credits: 'Credits, citations and license', evidence: 'Evidence URL',
    statement: 'Statement URL', artifact: 'Artifact URL', statement_sha256: 'Statement SHA-256',
    artifact_sha256: 'Artifact SHA-256', submission: 'Original submission digest'
  };
  const approving = type => type === 'statement' || type === 'proof';
  const issue = id => repo + '/issues/' + id.slice(4);

  function requireField(ok, message, field) {
    if (!ok) throw Object.assign(new Error(message), {field});
  }

  function text(value, field) {
    const name = names[field] || field;
    requireField(typeof value === 'string' && value.trim(), 'Complete the field “' + name + '”.', field);
    // Python's str.isprintable() permits ordinary spaces, excluding other
    // separators and Unicode control, format, surrogate and private characters.
    requireField(!/(?! )[\p{C}\p{Z}]/u.test(value),
      name + ' must use one printable line. Remove line breaks, tabs and invisible characters.', field);
    requireField([...value.trim()].length <= 8000, name + ' exceeds 8,000 characters.', field);
  }

  function https(value, key) {
    text(value, key);
    const authority = /^https:\/\/([^/?#]+)/i.exec(value);
    let url;
    try { url = new URL(value); } catch { /* handled below */ }
    requireField(url && authority && url.hostname && url.port !== '0' &&
      !/@|:$/.test(authority[1]) && !/[\s\\]/.test(value),
      names[key] + ' needs a valid HTTPS address without credentials, spaces or backslashes.', key);
    return url;
  }

  // Common moving links can be detected mechanically. A person must check
  // that other archives actually preserve the exact bytes at the given URL.
  function fixedVersion(value, key) {
    const {hostname, pathname} = https(value, key);
    const host = hostname.replace(/^www\./, '').replace(/\.$/, '');
    const parts = pathname.split('/');
    const commit = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;
    const gitMessage = names[key] + ' needs a full Git commit or a specific release archive. Branches can change.';
    if (host === 'github.com') {
      const code = ['blob', 'tree', 'raw', 'commit'].includes(parts[3]) && commit.test(parts[4]);
      const archive = parts[3] === 'archive' && commit.test(parts[4]?.replace(/\.(?:zip|tar\.gz)$/, ''));
      const release = parts[3] === 'releases' && ['download', 'tag'].includes(parts[4]) && !!parts[5];
      requireField(code || archive || release, gitMessage, key);
    }
    if (host === 'raw.githubusercontent.com') requireField(commit.test(parts[3]), gitMessage, key);
    if (host === 'codeload.github.com') requireField(commit.test(parts[4]), gitMessage, key);
    if (host === 'gist.github.com' || host === 'gist.githubusercontent.com') {
      requireField(commit.test(parts[3] === 'raw' ? parts[4] : parts[3]), gitMessage, key);
    }
    if (host === 'arxiv.org' && ['abs', 'pdf', 'src', 'html', 'e-print'].includes(parts[1])) {
      requireField(/v[1-9][0-9]*(?:\.pdf)?\/?$/i.test(pathname),
        names[key] + ' needs an explicit arXiv version, such as v2.', key);
    }
  }

  function checkHash(value, key) {
    requireField(typeof value === 'string' && hash.test(value),
      names[key] + ' must contain 64 lowercase hexadecimal digits.', key);
  }

  function validate(event) {
    requireField(event && typeof event === 'object' && typeof event.type === 'string' &&
      Object.hasOwn(fields, event.type), 'Choose a supported event.', 'type');
    const wanted = [...common, ...fields[event.type]].sort();
    requireField(JSON.stringify(wanted) === JSON.stringify(Object.keys(event).sort()),
      'Missing or unexpected event fields. Use the original payload without account IDs, dates or ledger metadata.');
    for (const key of wanted) {
      if (!['participants', 'conflicts', 'round', 'independent', 'human'].includes(key)) text(event[key], key);
    }
    requireField(login.test(event.actor), 'Enter a valid GitHub login without @.', 'actor');
    requireField(/^FMR-[1-9][0-9]*$/.test(event.id), 'Use FMR- followed by the original issue number.', 'id');
    requireField(Number.isSafeInteger(event.round) && event.round > 0, 'Invalid review round.', 'published');
    for (const key of ['statement_sha256', 'artifact_sha256', 'submission']) {
      if (Object.hasOwn(event, key)) checkHash(event[key], key);
    }
    for (const key of ['statement', 'artifact', 'evidence']) {
      if (Object.hasOwn(event, key)) https(event[key], key);
    }
    if (event.type === 'submit') {
      requireField(event.round === 1, 'Submissions must use round one.');
      requireField(['proof', 'disproof', 'formalization', 'partial'].includes(event.kind),
        'Choose a result type.', 'kind');
      for (const key of ['participants', 'conflicts']) {
        const list = event[key];
        requireField(Array.isArray(list) && list.every(n => typeof n === 'string' && login.test(n)),
          'Use comma-separated GitHub logins without @ in ' + key + '.', key);
        requireField(new Set(list.map(n => n.toLowerCase())).size === list.length,
          'Remove the duplicate login in ' + key + '.', key);
      }
      requireField(event.participants.some(n => n.toLowerCase() === event.actor.toLowerCase()),
        'Include your GitHub login in the participant list.', 'participants');
    }
    if (approving(event.type)) {
      requireField(event.human === true, 'Only a human who completed the review may approve it.', 'human');
      requireField(event.independent === true, 'Approval requires independent review.', 'independent');
      if (event.type === 'statement') {
        requireField(['new', 'known', 'uncertain'].includes(event.novelty),
          'Choose a novelty assessment.', 'novelty');
      } else {
        requireField(['manuscript', 'formal', 'computational'].includes(event.method),
          'Choose a review method.', 'method');
      }
    }
  }

  function checkContext(event, claim) {
    if (event.type === 'submit') {
      requireField(!claim, 'This issue already has a submission. Use a new issue for changed files.', 'id');
      fixedVersion(event.statement, 'statement');
      fixedVersion(event.artifact, 'artifact');
      return;
    }
    requireField(claim, 'Select a published claim or paste its original submission receipt.', 'published');
    for (const key of ['id', 'submission', 'round', 'statement_sha256', 'artifact_sha256']) {
      requireField(event[key] === claim[key], 'The claim binding changed. Reload the original claim.', 'published');
    }
    const {type} = event;
    const actor = event.actor.toLowerCase();
    const author = claim.author.toLowerCase() === actor;
    const approvers = Object.values(claim.approvals).map(n => n.toLowerCase());
    requireField(!['withdrawn', 'retracted'].includes(claim.status),
      'This claim is closed. Start a new claim for a new version.', 'published');
    if (approving(type)) {
      requireField(['submitted', 'in_review'].includes(claim.status),
        'This claim is closed to approvals. Check the latest discussion.', 'published');
      requireField(![...claim.participants, ...claim.conflicts].some(n => n.toLowerCase() === actor),
        'Participants and conflicted accounts cannot approve this claim.', 'actor');
      requireField(!Object.hasOwn(claim.approvals, type), 'This role already has an approval.', 'type');
      requireField(!approvers.includes(actor), 'The two reviews require different people.', 'actor');
    } else if (type === 'reopen') {
      requireField(claim.status === 'challenged' && author,
        'Only the author of a challenged claim may reopen it.', 'type');
    } else if (type === 'withdraw') {
      requireField(author && approvers.length < 2, 'Only the author may withdraw before acceptance.', 'type');
    } else if (type === 'retract') {
      requireField(approvers.length === 2 && (author || approvers.includes(actor)),
        'Retraction requires both approvals and the author or a current approving reviewer.', 'type');
    }
  }

  async function sha256(bytes) {
    requireField(globalThis.crypto?.subtle, 'SHA-256 requires a secure context. Use HTTPS or localhost.');
    const buffer = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(buffer)].map(n => n.toString(16).padStart(2, '0')).join('');
  }

  async function encode(event) {
    validate(event);
    // The event has fixed ASCII keys. Its only nested values are arrays of logins.
    const json = JSON.stringify(event, Object.keys(event).sort());
    const digest = await sha256(new TextEncoder().encode(json));
    const fence = String.fromCharCode(96).repeat(3);
    const comment = ['FMR v1 ' + digest, '', fence + 'json', json, fence].join('\n');
    requireField([...comment].length <= 60000, 'Shorten the receipt to 60,000 characters. Link a fuller report.');
    return {json, digest, comment};
  }

  // Only use this on the first event of a ledger replayed by FmrContinuity.
  // User drafts and pasted comments still go through strict encode().
  async function readPublishedSubmission(event) {
    const {at, actor_id, url, excluded_ids, ...original} = event;
    requireField(original.type === 'submit', 'Expected a published submission.');
    const {digest} = await encode(original);
    return {original, digest};
  }

  async function readComment(raw) {
    const body = raw.replace(/\r\n/g, '\n').trim();
    requireField(body.length <= 120000, 'Receipt exceeds the 60,000-character limit.');
    const lines = body.split('\n');
    requireField(lines.length === 5, 'Paste all five lines of the original FMR v1 comment.');
    let event;
    try { event = JSON.parse(lines[3]); } catch { throw new Error('The receipt JSON is invalid.'); }
    const encoded = await encode(event);
    // Reject noncanonical JSON, duplicate fields, changes to fencing or digest.
    requireField(encoded.comment === body, 'The comment or its digest was changed. Check the original Markdown.');
    return {event, digest: encoded.digest};
  }

  async function readSubmission(raw) {
    const {event, digest} = await readComment(raw);
    requireField(event.type === 'submit', 'Choose the original submission comment instead of a later review.');
    return {...event, submission: digest, author: event.actor, status: 'submitted', approvals: {}};
  }

  function credit(problem, artifact_sha256, rows) {
    text(problem, 'problem');
    checkHash(artifact_sha256, 'artifact_sha256');
    requireField(Array.isArray(rows) && rows.length, 'Add at least one contribution.');
    const contributions = rows.map(({name, role, contribution, source}) => {
      requireField(roles.includes(role), 'Choose a role for every contribution.');
      for (const [key, value] of Object.entries({name, contribution, source})) text(value, key);
      return {name, role, contribution, source};
    });
    requireField(new Set(contributions.map(item => JSON.stringify(item))).size === contributions.length,
      'Remove duplicate contributions before downloading.');
    return {version: 1, problem, artifact_sha256, contributions};
  }

  function recordCommand(url, id, creditComments) {
    const match = /^https:\/\/github\.com\/blakestone-x\/Finish-Math-Responsibly\/issues\/([1-9]\d*)#issuecomment-([1-9]\d*)$/i.exec(url);
    requireField(match && id === 'FMR-' + match[1], 'Use the exact comment permalink from the original claim issue.');
    requireField(!creditComments?.has(match[2]), 'This comment already records a credit approval. Use a fresh comment.');
    const normalized = issue(id) + '#issuecomment-' + match[2];
    return "python3 tools/review.py --record '" + normalized +
      "' >> ledger/events.jsonl &&\npython3 tools/review.py";
  }

  return {repo, roles, fields, issue, approving, requireField, checkHash, fixedVersion, checkContext,
    sha256, encode, readComment, readSubmission, readPublishedSubmission, credit, recordCommand};
})();

if (typeof module !== 'undefined' && module.exports) module.exports = receipts;

if (typeof document !== 'undefined') {
  const $ = id => document.getElementById(id);
  const read = id => $(id).value.trim();
  const write = (id, value) => { $(id).textContent = value; };
  const make = (tag, text = '', cls = '') => {
    const node = document.createElement(tag);
    node.textContent = text;
    node.className = cls;
    return node;
  };
  const link = (text, url) => {
    const a = make('a', text);
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return a;
  };
  function control(parent, text, id, type = 'text') {
    const label = make('label', text);
    const input = make(type === 'select' ? 'select' : 'input');
    if (type !== 'select') input.type = type;
    input.id = id;
    input.autocapitalize = 'off';
    label.append(input);
    parent.append(label);
    return input;
  }

  const {repo, roles, fields, issue, approving, requireField, fixedVersion, checkHash, checkContext,
    sha256, encode, readComment, readSubmission, readPublishedSubmission, credit, recordCommand} = receipts;
  const query = new URLSearchParams(location.search);
  const files = ['statement', 'artifact'];
  const purposes = {
    submit: 'Prepare one claim per fixed version. Search for earlier work and cite independent submissions.',
    statement: 'Check the original source, quantifiers, exceptions, assumptions and dated prior work. Approve only if the statement passes.',
    proof: 'Check every inference, counterexample and computation. Report unresolved gaps as a challenge.',
    challenge: 'Anyone can raise a concrete objection. A recorded challenge suspends verification.',
    reopen: 'The author answers all objections on unchanged files. Reopening starts a fresh round with no approvals.',
    withdraw: 'The author can end a claim before two approvals. Withdrawal is final.',
    retract: 'After two approvals, the author or a current approving reviewer can end the claim. Retraction is final.'
  };

  let savedTheme;
  try { savedTheme = JSON.parse(localStorage.getItem('fmr-theme')); } catch { /* optional */ }
  function theme(value) {
    document.documentElement.dataset.theme = value;
    $('theme').setAttribute('aria-pressed', String(value === 'dark'));
  }
  theme(['light','dark'].includes(savedTheme) ? savedTheme :
    matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  $('theme').onclick = () => {
    const mode = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    theme(mode);
    try { localStorage.setItem('fmr-theme', JSON.stringify(mode)); } catch { /* tab only */ }
  };

  let catalog, creditComments, selected, output, version = 0, bindingRequest = 0;
  const claims = new Map();
  const validity = new Map();
  function invalidate() {
    version++;
    output = null;
    $('result').hidden = true;
    $('record').hidden = true;
    $('permalink').value = '';
    for (const id of ['error', 'creditError', 'copyStatus', 'fileStatus', 'preview', 'commands']) write(id, '');
    $('inlineError')?.remove();
    for (const input of $('editor').querySelectorAll('[aria-invalid]')) {
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-errormessage');
    }
  }
  function fail(error, target = 'error') {
    write(target, error.message);
    const field = $(error.field);
    if (field && !field.matches(':disabled') && !field.closest('[hidden]')) {
      $('inlineError')?.remove();
      const message = make('span', error.message, 'inlineError');
      message.id = 'inlineError';
      field.after(message);
      field.setAttribute('aria-invalid', 'true');
      field.setAttribute('aria-errormessage', message.id);
      field.focus();
    }
  }
  function resetChecks() {
    for (const id of ['fixed', 'independent', 'human']) $(id).checked = false;
  }
  $('editor').addEventListener('input', event => {
    invalidate();
    const key = event.target.id;
    if (['type', 'actor', 'published', 'rawReceipt', 'problem', 'id', 'kind', 'method', 'novelty'].includes(key) ||
        files.some(name => key.startsWith(name) || key === 'review-' + name)) resetChecks();
  });

  function refreshLinks() {
    const type = read('type');
    const sending = type === 'submit';
    const template = sending ? 'proof' : approving(type) ? 'review' : 'correction';
    const url = new URL(repo + '/issues/new');
    url.searchParams.set('template', template + '.yml');
    const pid = sending ? read('problem') : selected?.problem;
    if (catalog?.has(pid)) url.searchParams.set('problem', pid);
    if (!sending && selected) url.searchParams.set('claim', issue(selected.id));
    $('issueLink').href = url.href;
    if (sending) document.querySelector('.claimIssue').href = url.href;
    else $('reportLink').href = url.href;
  }
  function refreshProblem() {
    const pid = read('problem');
    const item = catalog?.get(pid);
    const hint = $('problemHint');
    hint.classList.toggle('problem', !!catalog && !!pid && !item);
    if (item) {
      hint.replaceChildren(link(item.title + ' ↗', 'index.html#p/' + encodeURIComponent(pid)),
        ' · ' + item.source + (item.archived ? ' · Archived record' : ''));
    } else if (!catalog) hint.textContent = 'Waiting for the catalog check…';
    else if (pid) hint.textContent = 'Unknown ID. Match the exact spelling and capitalization in the index.';
    else hint.replaceChildren('Use the exact ID from the ', link('problem index ↗', 'index.html#index'), '.');
    refreshLinks();
  }
  function changeType() {
    invalidate();
    resetChecks();
    const type = read('type');
    const sending = type === 'submit';
    const approval = approving(type);
    $('submission').hidden = $('submission').disabled = !sending;
    $('followup').hidden = $('followup').disabled = sending;
    $('statementFields').hidden = type !== 'statement';
    $('proofFields').hidden = type !== 'proof';
    $('approval').hidden = !approval;
    $('fixedLabel').hidden = !sending && !approval;
    write('purpose', purposes[type]);
    write('beforeTitle', sending ? 'Open a claim issue' : 'Publish your report');
    write('beforeText', sending ? 'Give the problem ID, exact result, prior work and versioned files.' :
      'Cite the claim, file hashes, evidence and any limits on your findings.');
    refreshLinks();
  }

  function fileControls(name, claim) {
    const reviewing = !!claim;
    const title = name === 'statement' ? 'Statement' : 'Artifact';
    const key = reviewing ? 'review-' + name : name + '-file';
    const group = make('div', '', 'file');
    const digest = name + '_sha256';
    if (reviewing) {
      group.append(link(title + ' ↗', claim[name]), make('code', claim[digest]));
    } else {
      const url = control(group, title + ' URL', name, 'url');
      url.placeholder = 'https://';
    }
    const input = control(group, reviewing ? 'Compare a local ' + name + ' file (optional)' :
      'Hash a local ' + name + ' file (optional)', key, 'file');
    const status = make('p', '', 'small');
    status.setAttribute('role', 'status');
    const clear = make('button', 'Clear file');
    clear.type = 'button';
    clear.setAttribute('aria-label', 'Clear ' + name + ' file');
    clear.hidden = true;
    const hashInput = reviewing ? null : control(group, title + ' SHA-256', digest);
    if (hashInput) {
      hashInput.className = 'digest';
      hashInput.placeholder = '64 lowercase hexadecimal digits';
    }
    group.append(status, clear);
    const changed = async () => {
      invalidate();
      resetChecks();
      const file = input.files[0];
      clear.hidden = !file;
      if (hashInput) {
        hashInput.value = '';
        hashInput.readOnly = !!file;
      }
      status.classList.remove('problem');
      status.textContent = '';
      validity.delete(key);
      if (!file) return;
      validity.set(key, 'Wait for the file hash to finish.');
      status.textContent = 'Computing SHA-256…';
      try {
        const digestText = await sha256(await file.arrayBuffer());
        if (input.files[0] !== file || !group.isConnected) return;
        if (reviewing && digestText !== claim[digest]) {
          throw new Error('Digest mismatch. Check the version or raise a challenge. Local SHA-256 ' + digestText);
        }
        validity.delete(key);
        if (hashInput) hashInput.value = digestText;
        status.textContent = reviewing ? 'Exact SHA-256 match.' :
          'Computed from ' + file.size.toLocaleString('en-US') + ' bytes.';
      } catch (error) {
        if (input.files[0] !== file || !group.isConnected) return;
        const message = reviewing ? error.message : 'Cannot hash this file. Clear it and paste a digest from sha256sum.';
        status.classList.add('problem');
        status.textContent = message;
        validity.set(key, message);
      }
    };
    clear.onclick = () => { input.value = ''; changed(); input.focus(); };
    input.onchange = changed;
    return group;
  }

  function bind(claim, unpublished = false) {
    invalidate();
    resetChecks();
    selected = claim;
    $('binding').hidden = !claim;
    $('reviewFiles').replaceChildren();
    for (const name of files) validity.delete('review-' + name);
    if (claim) {
      $('claimTitle').replaceChildren(link(claim.id + ' ↗', issue(claim.id)), ' · ' + claim.title);
      write('claimState', claim.problem + ' · ' + claim.author + ' · Round ' + claim.round + ' · ' +
        (unpublished ? 'Pasted receipt only. Confirm the account and current state on GitHub.' :
          claim.status.replaceAll('_', ' ')));
      write('claimCredit', 'Credits · ' + claim.credits);
      write('claimPeople', 'Participants · ' + claim.participants.join(', ') +
        ' · Declared conflicts · ' + (claim.conflicts.join(', ') || 'None listed'));
      write('claimRoles', 'Statement review · ' + (claim.approvals.statement || 'No approval in this record') +
        ' · Argument review · ' + (claim.approvals.proof || 'No approval in this record'));
      write('originalDigest', claim.submission);
      for (const name of files) $('reviewFiles').append(fileControls(name, claim));
    }
    refreshLinks();
  }
  async function chooseClaim(raw = '', automatic = false) {
    const request = ++bindingRequest;
    const id = read('published');
    if (!automatic) bind(null);
    write('importError', '');
    try {
      const pasted = raw ? await readSubmission(raw) : null;
      const live = claims.get(pasted?.id || id);
      if (request !== bindingRequest || (!live && !pasted)) return;
      // Recompute the original event, even for a reopened claim. The round
      // on the summary may have advanced while the submit digest stays fixed.
      if (live) {
        const {original, digest} = await readPublishedSubmission(live.events[0]);
        requireField(original.id === live.id && digest === live.submission &&
          (!pasted || pasted.submission === digest) &&
          ['problem','artifact','statement','artifact_sha256','statement_sha256'].every(k => original[k] === live[k]),
          'The original submission differs from the published claim. Check the ledger before continuing.');
      }
      if (request !== bindingRequest) return;
      if (automatic && version !== initialVersion) {
        $('published').value = '';
        return;
      }
      requireField(catalog?.has((live || pasted).problem), 'This submission needs a recognized catalog ID.');
      $('published').value = live?.id || '';
      bind(live || pasted, !live);
      if (raw) $('paste').open = false;
    } catch (error) {
      if (request !== bindingRequest) return;
      $('paste').open = true;
      write('importError', error.message);
    }
  }

  // Resolve one snapshot before enabling claim selection. Never refresh an
  // already selected claim or rebuild a user's file controls in the background.
  async function readEdition({base, sha}, signal, local) {
    async function load(name, binary = false) {
      const response = await fetch(base + name, {
        signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error'
      });
      if (!response.ok || response.status !== 200) throw new Error('Unavailable snapshot');
      return binary ? response.arrayBuffer() : response.json();
    }
    const [manifest, ledger, credit, research] = await Promise.all([
      load('manifest.json'), load('reviews.json'), load('credit.json'), load('research.json')
    ]);
    requireField(research.schema === 1, 'Unsupported research snapshot.');
    let items;
    if (local && window.FmrContinuity.sameCatalog(local.manifest, manifest)) {
      items = local.items;
    } else {
      const bytes = await load('catalog.json.gz', true);
      requireField(await sha256(bytes) === manifest.sha256, 'Catalog bytes changed.');
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      const {meta, columns, rows} = await new Response(stream).json();
      const [id, title, source, archived] = ['id','title','source','archived'].map(key => columns.indexOf(key));
      requireField([1, 2].includes(meta.schema) && manifest.revision === meta.revision && manifest.synced === meta.synced &&
        manifest.total === rows.length && Math.min(id, title, source) >= 0, 'Invalid snapshot.');
      items = new Map();
      for (const row of rows) items.set(row[id], {title: row[title], source: row[source], archived: row[archived]});
      requireField(items.size === rows.length, 'Inconsistent IDs.');
    }
    // Check account bindings and credit comment reuse before exposing a claim.
    const history = {ledger, events: research.events, credit};
    window.FmrContinuity.check(local?.history ?? null, history, items);
    const published = new Map();
    for (const claim of ledger.claims) {
      requireField(items.has(claim.problem) && !published.has(claim.id) &&
        Array.isArray(claim.events) && claim.events.length && Number.isSafeInteger(claim.round) &&
        claim.round > 0 && claim.approvals && typeof claim.status === 'string',
        'Invalid claim history.');
      published.set(claim.id, claim);
    }
    // A stale cache or a partial publication must never undo a known event.
    if (local) for (const [id, prior] of local.published) {
      const next = published.get(id);
      requireField(next && next.submission === prior.submission && next.round >= prior.round &&
        prior.events.every((e, i) => JSON.stringify(next.events[i]) === JSON.stringify(e)),
        'Review history diverged.');
    }
    return {sha, manifest, items, published, history};
  }

  async function loadData() {
    $('retry').hidden = true;
    $('published').disabled = $('build').disabled = $('loadReceipt').disabled = true;
    write('snapshot', 'Checking the catalog fingerprint…');
    try {
      const local = await readEdition({base: ''}, AbortSignal.timeout(30000));
      let edition = local;
      try {
        // Activity can change even when the catalog fingerprint stays the same.
        const signal = AbortSignal.timeout(6000);
        const pin = await window.FmrContinuity.resolveEdition(signal);
        edition = await readEdition(pin, signal, local);
      } catch { /* Keep the complete bundled edition on any remote failure. */ }
      const {manifest, items, published} = edition;
      creditComments = window.FmrContinuity.creditComments(edition.history.credit);
      catalog = items;
      write('edition', edition === local ?
        'Using bundled records. Public updates could not be confirmed. Check the latest claim and round on GitHub.' :
        'Loaded the public GitHub review snapshot at FMR commit ' + edition.sha.slice(0, 12) +
        '. This tab will keep that edition while you work.');
      for (const [id, claim] of published) {
        claims.set(id, claim);
        $('published').add(new Option(id + ' · ' + claim.title, id));
      }
      const claimId = query.get('claim');
      write('snapshot', 'Catalog fingerprint matched. ' + items.size.toLocaleString('en-US') +
        ' problem IDs · ' + claims.size.toLocaleString('en-US') + ' published claims. Upstream catalog revision ' +
        manifest.revision.slice(0, 12) + '.');
      write('claimHint', !claims.size ? 'No claims in this snapshot. Paste an original receipt below.' :
        claimId && !claims.has(claimId) ? 'Claim absent from the snapshot. Check its original receipt.' :
          'The selected claim supplies the original digest, fixed files and current round.');
      refreshProblem();
      if (claims.has(claimId)) {
        // Only auto-select a deep link if the editor is untouched, including
        // while the initial comment digest is being checked.
        if (version === initialVersion && !read('rawReceipt')) {
          $('published').value = claimId;
          await chooseClaim('', true);
        }
        if (!selected) write('claimHint', 'Select ' + claimId + ' to use the linked claim, or paste a receipt.');
      }
      $('published').disabled = $('build').disabled = $('loadReceipt').disabled = false;
    } catch {
      const message = 'Could not check the catalog and review snapshot. Use HTTPS or localhost with a recent browser, then retry. The review guide includes the offline command.';
      write('edition', message);
      write('snapshot', message);
      write('problemHint', message);
      write('claimHint', message);
      $('retry').hidden = false;
    }
  }

  function download(filename, text, mime = 'application/json') {
    const blob = new Blob([text], {type: mime + ';charset=utf-8'});
    const href = URL.createObjectURL(blob);
    const anchor = make('a');
    anchor.href = href;
    anchor.download = filename;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(href), 30000);
  }
  async function copy(value, target, fallback) {
    try {
      await navigator.clipboard.writeText(value);
      write(target, 'Copied.');
    } catch {
      write(target, fallback);
    }
  }

  let rowID = 0;
  $('addCredit').onclick = () => {
    invalidate();
    const id = 'credit-' + (++rowID);
    const row = make('div', '', 'credit');
    const pair = make('div', '', 'pair');
    row.append(pair);
    const name = control(pair, 'Public name or alias', id + '-name');
    const role = control(pair, 'Role', id + '-role', 'select');
    role.add(new Option('Choose a role', ''));
    for (const value of roles) {
      const label = value === 'ai_tool' ? 'AI tool' : value[0].toUpperCase() + value.slice(1).replaceAll('_', ' ');
      role.add(new Option(label, value));
    }
    control(row, 'Specific contribution', id + '-contribution');
    control(row, 'Citation or fixed source', id + '-source');
    const remove = make('button', 'Remove contribution');
    remove.type = 'button';
    remove.onclick = () => {
      invalidate();
      row.remove();
      $('saveCredit').hidden = !$('contributions').childElementCount;
      $('addCredit').focus();
    };
    row.id = id;
    row.append(remove);
    $('contributions').append(row);
    $('saveCredit').hidden = false;
    name.focus();
  };
  function checkProblem() {
    const problem = read('problem');
    requireField(catalog?.has(problem), 'Enter an exact catalog ID from the problem index.', 'problem');
    return problem;
  }
  $('saveCredit').onclick = () => {
    try {
      const rows = [...$('contributions').children].map(row => {
        const values = {};
        for (const key of ['name','role','contribution','source']) values[key] = read(row.id + '-' + key);
        return values;
      });
      const data = credit(checkProblem(), read('artifact_sha256'), rows);
      download('credit.json', JSON.stringify(data, null, 2) + '\n');
      write('creditError', '');
    } catch (error) { fail(error, 'creditError'); }
  };

  function authorFiles() {
    const data = {};
    for (const name of files) {
      const file = name + '-file';
      requireField(!validity.has(file), validity.get(file), file);
      data[name] = read(name);
      fixedVersion(data[name], name);
      const hash = name + '_sha256';
      data[hash] = read(hash);
      checkHash(data[hash], hash);
    }
    return data;
  }
  $('copyFiles').onclick = () => {
    try {
      const data = authorFiles();
      const value = files.map(key => key + ' URL ' + data[key] + '\nSHA-256 ' + data[key + '_sha256']).join('\n\n');
      copy(value, 'fileStatus', 'Clipboard unavailable. Copy the URLs and SHA-256 values above.');
    } catch (error) { fail(error, 'fileStatus'); }
  };
  const logins = id => read(id) ? read(id).split(',').map(name => name.trim()) : [];
  function draft() {
    const type = read('type');
    const sending = type === 'submit';
    const event = {type, actor: read('actor'), ai: read('ai')};
    requireField(event.actor, 'Enter your GitHub login without @.', 'actor');
    if (sending) {
      const problem = checkProblem();
      const id = read('id');
      Object.assign(event, {
        id: /^\d+$/.test(id) ? 'FMR-' + id : id, round: 1, problem,
        title: read('title'), kind: read('kind'), participants: logins('participants'),
        conflicts: logins('conflicts'), credits: read('credits'), ...authorFiles()
      });
    } else {
      requireField(selected, 'Select a published claim or paste its original receipt.', 'published');
      for (const key of ['id','round','submission','artifact_sha256','statement_sha256']) event[key] = selected[key];
      Object.assign(event, {notes: read('notes'), evidence: read('evidence')});
      if (approving(type)) {
        for (const name of files) {
          const key = 'review-' + name;
          requireField(!validity.has(key), validity.get(key), key);
          fixedVersion(selected[name], name);
        }
        event.human = $('human').checked;
        event.independent = $('independent').checked;
        if (type === 'statement') Object.assign(event, {novelty: read('novelty'), prior_work: read('prior_work')});
        else event.method = read('method');
      }
    }
    checkContext(event, sending ? claims.get(event.id) : selected);
    return event;
  }
  $('editor').onsubmit = async e => {
    e.preventDefault();
    invalidate();
    const request = version;
    try {
      const event = draft();
      const encoded = await encode(event);
      if (request !== version) return;
      requireField($('fixedLabel').hidden || $('fixed').checked,
        'Check the fixed versions and both SHA-256 values before continuing.', 'fixed');
      output = {...encoded, id: event.id};
      write('resultInfo', event.id + ' · ' + event.type + ' · Round ' + event.round +
        ' · Post from the GitHub account ' + event.actor + '.');
      write('preview', encoded.comment);
      $('post').href = issue(event.id);
      write('post', event.id + ' ↗');
      write('linkHint', 'Paste the permalink to prepare the recording command.');
      $('result').hidden = false;
      $('resultTitle').focus();
    } catch (error) {
      if (request === version) fail(error);
    }
  };
  $('copyComment').onclick = () => copy(output.comment, 'copyStatus', 'Clipboard unavailable. Select and copy the preview.');
  $('saveEvent').onclick = () => download('event.json', output.json + '\n');
  $('saveComment').onclick = () => download('receipt.md', output.comment, 'text/markdown');
  $('permalink').oninput = () => {
    $('record').hidden = true;
    write('commands', '');
    if (!output || !read('permalink')) {
      write('linkHint', 'Paste the permalink to prepare the recording command.');
      return;
    }
    try {
      write('commands', recordCommand(read('permalink'), output.id, creditComments));
      $('record').hidden = false;
      write('linkHint', 'Issue number matched. The recorder will fetch and authenticate the comment.');
    } catch (error) { write('linkHint', error.message); }
  };

  for (const name of files) $('authorFiles').append(fileControls(name));
  $('type').onchange = changeType;
  $('problem').oninput = refreshProblem;
  $('published').onchange = () => {
    $('rawReceipt').value = '';
    chooseClaim();
  };
  $('rawReceipt').oninput = () => {
    ++bindingRequest;
    $('published').value = '';
    write('importError', '');
    bind(null);
  };
  $('loadReceipt').onclick = () => {
    if (read('rawReceipt')) chooseClaim(read('rawReceipt'));
    else write('importError', 'Paste the complete original submission comment.');
  };
  let inspection = 0;
  $('inspectInput').oninput = () => {
    inspection++;
    write('inspection', '');
  };
  $('inspect').onclick = async () => {
    const request = ++inspection;
    try {
      const {event, digest} = await readComment(read('inspectInput'));
      if (request !== inspection) return;
      $('inspection').classList.remove('problem');
      write('inspection', 'Format and digest match · ' + event.id + ' · ' + event.type + ' · Round ' +
        event.round + ' · Declared account ' + event.actor + ' · SHA-256 ' + digest);
    } catch (error) {
      if (request !== inspection) return;
      $('inspection').classList.add('problem');
      write('inspection', error.message);
    }
  };
  $('retry').onclick = loadData;
  $('problem').value = query.get('problem') || '';
  const requested = query.get('type');
  if (requested && Object.hasOwn(fields, requested)) $('type').value = requested;
  else if (query.has('claim')) $('type').value = 'statement';
  changeType();
  refreshProblem();
  const initialVersion = version;
  loadData();
}

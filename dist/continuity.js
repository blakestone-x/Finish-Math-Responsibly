'use strict';
// Replay checks consistency only. GitHub authentication runs in tools/review.py and tools/credit.py.
// Neither a digest nor replay establishes mathematical correctness.
window.FmrContinuity = (() => {
  const require = (ok, reason) => {
    if (!ok) throw new Error('Invalid activity snapshot: ' + reason);
  };
  // Resolve the branch once. Only the commit ID crosses into download URLs.
  const repository = 'blakestone-x/Finish-Math-Responsibly';
  const raw = 'https://raw.githubusercontent.com/' + repository + '/';
  const validCommit = sha => typeof sha === 'string' && /^[a-f0-9]{40}$/.test(sha) && !/^0+$/.test(sha);
  function editionSha(base) {
    if (typeof base !== 'string') return null;
    const sha = base.slice(raw.length,raw.length+40);
    return validCommit(sha) && base === raw + sha + '/dist/' ? sha : null;
  }
  async function resolveEdition(signal = AbortSignal.timeout(6000)) {
    const response = await fetch('https://api.github.com/repos/' + repository + '/git/ref/heads/main', {
      credentials:'omit', referrerPolicy:'no-referrer', redirect:'error', cache:'no-cache', signal
    });
    require(response.ok && response.status === 200, 'edition unavailable');
    const ref = await response.json();
    require(ref?.ref === 'refs/heads/main' && ref.object?.type === 'commit' &&
      validCommit(ref.object.sha), 'invalid edition reference');
    const sha = ref.object.sha;
    return {sha, base:raw + sha + '/dist/'};
  }

  // All three readers reuse the bundled bytes only for a matching edition.
  function sameCatalog(local, remote) {
    require(remote.schema === 2 && validCommit(remote.revision) &&
      typeof remote.synced === 'string' && Number.isFinite(Date.parse(remote.synced)),
      'incompatible catalog');
    if (local.sha256 !== remote.sha256) {
      require(Date.parse(remote.synced) > Date.parse(local.synced), 'older or conflicting catalog');
      return false;
    }
    require(['schema','revision','synced','total','conflicts','changesHash'].every(key =>
      remote[key] === local[key]), 'inconsistent catalog metadata');
    return true;
  }

  const login = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/i;
  const issue = /^https:\/\/github\.com\/blakestone-x\/Finish-Math-Responsibly\/issues\/[1-9]\d{0,15}$/;
  const comment = /^https:\/\/github\.com\/blakestone-x\/Finish-Math-Responsibly\/issues\/([1-9]\d*)#issuecomment-([1-9]\d*)$/i;
  const digest = /^[0-9a-f]{64}$/;
  // Like str.isprintable(), allow ASCII spaces in place. Removing them first
  // could join two lone surrogates into a seemingly valid code point.
  const plain = value => typeof value === 'string' && !/(?! )[\p{C}\p{Z}]/u.test(value);
  const userName = s => typeof s === 'string' && login.test(s);
  const lower = s => s.toLowerCase();
  const pair = (a, b) => JSON.stringify([a, b]);
  function equal(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a) && a.length !== b.length) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && equal(a[k], b[k]));
  }
  function prefix(before, after) {
    require(Array.isArray(before) && Array.isArray(after) && before.length <= after.length &&
      before.every((e, i) => equal(e, after[i])), 'history was removed or altered');
  }
  function fields(event, keys, reason = 'unexpected event fields') {
    require(event && !Array.isArray(event) && Object.keys(event).length === keys.length &&
      keys.every(k => Object.hasOwn(event, k)), reason);
  }
  function link(s, reason = 'invalid HTTPS link') {
    // URL normalizes away an empty port. Check the original authority first.
    const authority = /^https:\/\/([^/?#]+)/i.exec(s)?.[1];
    require(authority && !/[\s\\]/.test(s) && !/@|:$/.test(authority), reason);
    let url;
    try { url = new URL(s); } catch { /* reject malformed hosts and ports below */ }
    require(url && url.port !== '0', reason);
  }

  // Small synchronous SHA-256 for the bounded, UTF-8 canonical submission only.
  // The caller must be able to reject a snapshot before exposing any state.
  const constants = [
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
  ];
  function sha256(text) {
    const bytes = new TextEncoder().encode(text);
    const data = new DataView(new ArrayBuffer(Math.ceil((bytes.length + 9) / 64) * 64));
    new Uint8Array(data.buffer).set(bytes);
    data.setUint8(bytes.length, 128);
    data.setUint32(data.byteLength - 4, bytes.length * 8);
    const h = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,
      0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
    const w = new Uint32Array(64);
    const rotate = (x, n) => (x >>> n) | (x << (32 - n));
    for (let offset = 0; offset < data.byteLength; offset += 64) {
      let [a,b,c,d,e,f,g,z] = h;
      for (let i = 0; i < 64; i++) {
        if (i < 16) w[i] = data.getUint32(offset + 4*i);
        else {
          const x = w[i-15], y = w[i-2];
          w[i] = w[i-16] + (rotate(x,7) ^ rotate(x,18) ^ (x >>> 3)) +
            w[i-7] + (rotate(y,17) ^ rotate(y,19) ^ (y >>> 10));
        }
        const t = z + (rotate(e,6) ^ rotate(e,11) ^ rotate(e,25)) +
          ((e & f) ^ (~e & g)) + constants[i] + w[i];
        const u = (rotate(a,2) ^ rotate(a,13) ^ rotate(a,22)) + ((a & b) ^ (b & c) ^ (a & c));
        z = g; g = f; f = e; e = (d+t) | 0;
        d = c; c = b; b = a; a = (t+u) | 0;
      }
      [a,b,c,d,e,f,g,z].forEach((v,i) => { h[i] += v; });
    }
    return Array.from(h, v => v.toString(16).padStart(8,'0')).join('');
  }

  function identities() {
    const names = new Map(), accounts = new Map();
    function bind(name, id) {
      require((!names.has(name) || names.get(name) === id) &&
        (!accounts.has(id) || accounts.get(id) === name), 'inconsistent account');
      names.set(name,id);
      accounts.set(id,name);
    }
    function event(e) {
      require(userName(e.actor) && Number.isSafeInteger(e.actor_id) && e.actor_id > 0, 'invalid account');
      bind(lower(e.actor), e.actor_id);
      const t = Date.parse(e.at);
      require(typeof e.at === 'string' && /^\d{4}-/.test(e.at) && t <= Date.now() &&
        new Date(t).toISOString().replace('.000Z','Z') === e.at, 'invalid timestamp');
    }
    return {bind, event};
  }
  const common = 'id type actor round statement_sha256 artifact_sha256 ai';
  const follow = 'submission notes evidence';
  const extra = {
    submit: 'title problem kind credits participants conflicts artifact statement',
    statement: follow + ' human independent novelty prior_work',
    proof: follow + ' human independent method',
    challenge: follow, reopen: follow, withdraw: follow, retract: follow
  };
  function receipt(e, id, seen, identity) {
    require(Object.hasOwn(extra, e.type), 'unknown receipt type');
    const keys = (common + ' ' + extra[e.type] + ' actor_id url at').split(' ');
    if (e.type === 'submit' && Object.hasOwn(e, 'excluded_ids')) keys.push('excluded_ids');
    fields(e, keys);
    identity.event(e);
    // Account IDs are recorder metadata. The FMR v1 receipt text stays unchanged.
    const {at, actor_id, url, excluded_ids, ...payload} = e;
    const match = typeof url === 'string' && comment.exec(url);
    require(match && id === 'FMR-' + match[1] && e.id === id && !seen.has(match[2]), 'wrong or duplicate receipt');
    seen.add(match[2]);
    for (const [key, value] of Object.entries(payload)) {
      if (['round','participants','conflicts','independent','human'].includes(key)) continue;
      require(plain(value) && value.trim() && [...value.trim()].length <= 8000, 'invalid receipt text');
    }
    require(Number.isSafeInteger(e.round) && e.round > 0 && digest.test(e.statement_sha256) &&
      digest.test(e.artifact_sha256), 'invalid files or round');
    if (e.type === 'submit') {
      link(e.statement);
      link(e.artifact);
      require(e.round === 1 && ['proof','disproof','partial','formalization'].includes(e.kind), 'invalid submission');
      for (const names of [e.participants, e.conflicts]) {
        require(Array.isArray(names) && names.every(userName) && new Set(names.map(lower)).size === names.length,
          'invalid attribution');
      }
      require(e.participants.map(lower).includes(lower(e.actor)), 'missing author');
      const excluded = new Set([...e.participants,...e.conflicts].map(lower));
      excluded.delete(lower(e.actor));
      require(Object.hasOwn(e, 'excluded_ids') === (excluded.size > 0), 'unexpected or missing excluded IDs');
      if (excluded.size) {
        require(excluded_ids && typeof excluded_ids === 'object' && !Array.isArray(excluded_ids) &&
          Object.keys(excluded_ids).length === excluded.size, 'invalid excluded ID map');
        const used = new Set([actor_id]);
        for (const name of excluded) {
          const id = excluded_ids[name];
          require(Object.hasOwn(excluded_ids, name) && Number.isSafeInteger(id) && id > 0 &&
            !used.has(id), 'invalid or duplicate excluded account');
          used.add(id);
        }
      }
    } else link(e.evidence);
    const json = JSON.stringify(payload, Object.keys(payload).sort());
    require([...json].length + 85 <= 60000, 'oversized receipt');
    return {payload, json};
  }
  function transition(c, e) {
    const actor = lower(e.actor), author = actor === lower(c.author);
    require(!['withdrawn','retracted'].includes(c.status) && e.at >= c.updated &&
      ['round','submission','statement_sha256','artifact_sha256'].every(k => e[k] === c[k]),
      'closed claim or wrong submission, round, time or files');
    const reviewers = Object.values(c.approvals);
    switch (e.type) {
      case 'statement':
      case 'proof':
        require(['submitted','in_review'].includes(c.status) && e.human === true && e.independent === true &&
          ![...c.participants,...c.conflicts].map(lower).includes(actor) &&
          !Object.values(c.events[0].excluded_ids ?? {}).includes(e.actor_id) &&
          !Object.hasOwn(c.approvals,e.type) && !reviewers.includes(actor), 'ineligible review');
        if (e.type === 'statement') {
          require(['known','new','uncertain'].includes(e.novelty), 'invalid novelty');
          c.novelty = e.novelty;
        } else require(['manuscript','formal','computational'].includes(e.method), 'invalid method');
        c.approvals[e.type] = actor;
        c.status = 'in_review';
        if (reviewers.length === 1)
          c.status = ['proof','disproof'].includes(c.kind) && c.novelty === 'new' ? 'verified' : 'reviewed';
        break;
      case 'challenge':
        c.status = 'challenged';
        break;
      case 'reopen':
        require(c.status === 'challenged' && author, 'invalid reopening');
        Object.assign(c, {status:'submitted',round:c.round+1,approvals:{},novelty:null});
        break;
      case 'withdraw':
        require(author && reviewers.length < 2, 'invalid withdrawal');
        c.status = 'withdrawn';
        break;
      case 'retract':
        require(reviewers.length === 2 && (author || reviewers.includes(actor)), 'invalid retraction');
        c.status = 'retracted';
        break;
      default: throw new Error('Unexpected submission');
    }
    c.updated = e.at;
  }

  // Mirror tools/credit.py's offline rules. Check the complete event sequence
  // before trusting any status, current version or contributor lookup.
  const creditRoles = new Set(('proposer prior_work proof counterexample key_idea partial_result computation ' +
    'exposition translation formalization target statement_review proof_review replication ' +
    'gap_report correction curation software archive ai_tool operator other').split(' '));
  function creditFields(item, textKeys, otherKeys = []) {
    fields(item, [...textKeys, ...otherKeys], 'unexpected credit fields');
    for (const key of textKeys) {
      const value = item[key];
      require(plain(value) && value && value.trim() === value && value.length <= 16000 && [...value].length <= 8000,
        'invalid credit text');
    }
  }
  function creditDate(day, latest) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day.startsWith('0000') || day > latest) return false;
    // Date.parse can roll a nonexistent day into the following month.
    const time = Date.parse(day);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0,10) === day;
  }
  function creditEvent(e, today) {
    require(['record','correct','dispute','uphold','withdraw'].includes(e?.type), 'invalid credit event');
    const keys = 'id type problem recorded date basis evidence note'.split(' ');
    if (e.type !== 'record') keys.push('previous');
    const attribution = e.type === 'record' || e.type === 'correct';
    const other = attribution ? ['contributions'] : [];
    if (attribution && Object.hasOwn(e,'artifact_sha256')) keys.push('artifact_sha256');
    if (Object.hasOwn(e,'approvals')) other.push('approvals');
    creditFields(e, keys, other);
    require(/^[a-z][a-z0-9-]{0,79}$/.test(e.id), 'invalid credit event ID');
    require(['primary','secondary','attestation','discussion'].includes(e.basis), 'invalid credit basis');
    require(e.evidence.startsWith('https://'), 'invalid credit evidence');
    link(e.evidence, 'invalid credit evidence');
    require(creditDate(e.recorded, today), 'invalid credit recording date');
    if (e.date !== 'unknown') {
      const day = e.date + (e.date.length === 4 ? '-01-01' : e.date.length === 7 ? '-01' : '');
      require(creditDate(day, e.recorded), 'invalid credit evidence date');
    }
    if (!attribution) return;
    if (Object.hasOwn(e,'artifact_sha256')) require(digest.test(e.artifact_sha256), 'invalid credit artifact');
    require(Array.isArray(e.contributions) && e.contributions.length, 'missing credit contributions');
    const unique = new Set();
    for (const item of e.contributions) {
      creditFields(item, ['name','role','contribution','source']);
      require(creditRoles.has(item.role), 'invalid credit role');
      const key = JSON.stringify([item.name,item.role,item.contribution,item.source]);
      require(!unique.has(key), 'duplicate credit contribution');
      unique.add(key);
    }
  }

  // Decision makers must be fresh within a history. Comment IDs are unique
  // across all histories and review receipts, even under another issue URL.
  function creditVotes(votes, voters, comments) {
    require(Array.isArray(votes) && votes.length >= 2, 'invalid credit approvals');
    let issue;
    for (const vote of votes) {
      creditFields(vote, ['url','reasons'], ['actor_id']);
      const actor = vote.actor_id;
      require(Number.isSafeInteger(actor) && actor > 0 && !voters.has(actor), 'invalid or reused credit voter');
      voters.add(actor);
      const match = comment.exec(vote.url);
      require(match && !comments.has(match[2]), 'invalid or reused credit approval');
      issue ??= match[1];
      require(issue === match[1], 'credit approvals on different issues');
      comments.add(match[2]);
    }
  }

  function creditComments(credit, ids) {
    require(credit?.schema === 1 && Array.isArray(credit.events), 'invalid credit register');
    const {events} = credit, today = new Date().toISOString().slice(0,10);
    const roots = new Map(), voters = new Map(), comments = new Set();
    // Catalog IDs and exact display names can also be Object prototype keys.
    const records = Object.create(null), byProblem = Object.create(null), byContributor = Object.create(null);
    for (const [i,e] of events.entries()) {
      creditEvent(e, today);
      const {id,type,problem,previous} = e;
      require(!roots.has(id), 'duplicate credit event ID');
      require(ids === undefined || ids.has(problem), 'unknown credit problem');
      const root = type === 'record' ? id : roots.get(previous);
      if (type === 'record') {
        (byProblem[problem] ??= []).push(root);
        records[root] = {status:'documented', current:i, history:[]};
        voters.set(root, new Set());
      } else {
        require(root, 'missing earlier credit event');
        const last = events[records[root].history.at(-1)];
        require(last.id === previous && last.problem === problem, 'wrong previous credit event or problem');
        require(last.recorded <= e.recorded, 'backdated credit change');
      }
      const record = records[root], excluded = voters.get(root);
      const pending = record.status === 'disputed';
      if (type === 'uphold' || type === 'withdraw') require(pending, 'no pending credit dispute');
      if (type === 'correct') {
        require(e.artifact_sha256 === events[record.history[0]].artifact_sha256, 'different credit artifact');
      }
      // An adjudicated attribution cannot later be changed unilaterally.
      if (['correct','uphold','withdraw'].includes(type) && (pending || excluded.size)) {
        creditVotes(e.approvals, excluded, comments);
      } else require(!Object.hasOwn(e,'approvals'), 'unexpected credit approvals');

      if (type === 'withdraw') record.current = null;
      if (type === 'correct') record.current = i;
      record.status = type === 'dispute' ? 'disputed' : record.current === null ? 'withdrawn' : 'documented';
      record.history.push(i);
      roots.set(id, root);
      // Retain earlier names, once per history in first-appearance order.
      for (const {name} of e.contributions ?? []) {
        if (lower(name) !== 'unknown') (byContributor[name] ??= new Set()).add(root);
      }
    }
    for (const name of Object.keys(byContributor)) byContributor[name] = [...byContributor[name]];
    require(equal(credit, {schema:1, events, records, byProblem, byContributor}), 'stale or invalid credit register');
    return comments;
  }

  function replay(claims, ids, identity, credit) {
    const seen = creditComments(credit, ids), accepted = new Map(), claimIds = new Set();
    const replayed = claims.map(({id, events}) => {
      const first = events[0];
      require(first?.type === 'submit', 'missing initial submission');
      require(!claimIds.has(id) && ids.has(first.problem), 'duplicate claim or unknown problem');
      claimIds.add(id);
      const {payload, json} = receipt(first, id, seen, identity);
      const c = {...payload, author:first.actor, submitted:first.at, updated:first.at,
        submission:sha256(json), status:'submitted', approvals:{}, novelty:null, events};
      for (const e of events.slice(1)) {
        receipt(e, id, seen, identity);
        transition(c,e);
      }
      // Bind collaborators across claims after the role-specific checks.
      for (const [name, account] of Object.entries(first.excluded_ids ?? {})) {
        identity.bind(name, account);
      }
      if (['verified','reviewed'].includes(c.status) && ['proof','disproof'].includes(c.kind)) {
        const key = pair(c.problem,c.statement_sha256);
        if (!accepted.has(key)) accepted.set(key,[]);
        accepted.get(key).push(c);
      }
      return c;
    });
    const contested = new Set();
    for (const group of accepted.values()) {
      if (new Set(group.map(c => c.kind)).size > 1) {
        contested.add(group[0].problem);
        for (const c of group) c.status = 'contested';
      }
    }
    return {replayed, contested};
  }

  function reviews(before, ledger, ids, identity, credit) {
    const {claims, verified} = ledger;
    require(Array.isArray(claims) && Array.isArray(verified) && before.length <= claims.length, 'missing claims');
    claims.forEach((c,i) => prefix(i < before.length ? before[i].events : [], c.events));
    const {replayed, contested} = replay(claims, ids, identity, credit);
    const expected = new Set();
    replayed.forEach((c,i) => {
      require(equal(claims[i], c), 'claim does not match its receipts');
      if (c.status === 'verified' && !contested.has(c.problem)) expected.add(c.problem);
    });
    require(expected.size === verified.length && verified.every(id => expected.delete(id)), 'unearned verification');
  }

  // Match review.encode, including sorted keys inside excluded_ids. Comparing
  // the whole line rejects duplicate keys that JSON.parse would silently drop.
  function canonical(value, depth = 0) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    require(depth < 2, 'unexpected receipt nesting');
    if (Array.isArray(value)) return '[' + value.map(v => canonical(v, depth+1)).join(',') + ']';
    return '{' + Object.keys(value).sort().map(k =>
      JSON.stringify(k) + ':' + canonical(value[k], depth+1)).join(',') + '}';
  }

  // The checked summary groups receipts by claim in submission order. Match
  // only the first published lines, then validate the entire ledger privately.
  function compareLedger({ledger, events:researchEvents, credit}, rawText, ids, problem) {
    const limit = 4 * 1024 * 1024, encoder = new TextEncoder();
    require(typeof rawText === 'string' && rawText.length <= limit &&
      encoder.encode(rawText).length <= limit, 'invalid ledger size');
    const prefixLength = ledger.claims.reduce((total, c) => total + c.events.length, 0);
    const groups = new Map();
    let count = 0;
    for (let start = 0; start < rawText.length;) {
      const end = rawText.indexOf('\n', start);
      require(end > start, 'empty or unterminated ledger line');
      const line = rawText.slice(start, end);
      start = end + 1;
      require(encoder.encode(line).length <= 512 * 1024, 'oversized ledger line');
      let event;
      try { event = JSON.parse(line); }
      catch { throw new Error('Invalid activity snapshot: malformed ledger JSON'); }
      require(typeof event?.id === 'string' && typeof event.type === 'string' &&
        canonical(event) === line, 'noncanonical ledger receipt');
      const {id} = event;
      if (!groups.has(id)) groups.set(id, {id, index:groups.size, events:[], published:0, challenges:0});
      const group = groups.get(id);
      if (count < prefixLength) {
        const expected = ledger.claims[group.index]?.events[group.events.length];
        require(equal(expected, event), 'published receipts differ from ledger prefix');
        group.published++;
      } else if (event.type === 'challenge') group.challenges++;
      group.events.push(event);
      count++;
    }
    require(count >= prefixLength, 'ledger shorter than published history');
    // Include pending actors and excluded accounts in the same identity check
    // as the research history displayed alongside this review snapshot.
    const identity = identities();
    replay([...groups.values()], ids, identity, credit);
    research([], researchEvents, ids, identity);

    // Only submissions carry a problem ID. Scope counts after full replay so
    // unrelated receipts still participate in prefix and identity checks.
    const scoped = problem !== undefined;
    require(!scoped || (typeof problem === 'string' && ids.has(problem)), 'unknown problem');
    const result = {published:0, pending:0, challenges:0};
    if (scoped) result.affected = [];
    for (const {id, events, published, challenges} of groups.values()) {
      if (scoped && events[0].problem !== problem) continue;
      const pending = events.length - published;
      result.published += published;
      result.pending += pending;
      result.challenges += challenges;
      if (scoped && pending) result.affected.push({id, pending, challenges});
    }
    return result;
  }

  function research(before, events, ids, identity) {
    prefix(before,events);
    const seen = new Map(), active = new Set(), closed = new Set(), texts = new Set(), daily = new Map();
    const key = e => JSON.stringify([e.actor_id,e.problem,e.kind,e.role,e.parent]);
    for (const e of events) {
      fields(e, 'problem kind role summary evidence parent actor at actor_id url'.split(' '));
      identity.event(e);
      const {problem,kind,role,summary,evidence,parent,actor_id:user,url} = e;
      require(Object.keys(e).every(k => k === 'actor_id' || plain(e[k])) &&
        ids.has(problem) && issue.test(url) && !seen.has(url) &&
        ['interest','request','offer','attempt','obstacle','partial','update','close'].includes(kind) &&
        ['researcher','reviewer','formalizer','programmer','editor','historian','organizer'].includes(role),
        'invalid research activity');
      const normalized = lower(summary.trim()).replace(/ +/g,' ');
      const text = pair(user,normalized), day = pair(user,e.at.slice(0,10));
      require([...summary].length >= 20 && [...summary].length <= 1500 &&
        new Set(normalized).size >= 6 && !/https?:\/\/|www\./.test(normalized) && !texts.has(text), 'invalid summary');
      texts.add(text);
      daily.set(day, (daily.get(day) || 0) + 1);
      require(daily.get(day) <= 10, 'too many submissions');
      if (evidence || ['partial','attempt'].includes(kind)) {
        link(evidence);
        require(!evidence.includes('@') && [...evidence].length <= 2048, 'invalid evidence');
      }
      if (parent || ['offer','update','close'].includes(kind)) {
        const prior = seen.get(parent);
        require(prior && prior.problem === problem && prior.at <= e.at, 'invalid parent');
        if (kind === 'offer') require(prior.kind === 'request' && !closed.has(parent), 'inactive request');
        if (kind === 'update' || kind === 'close') {
          require(prior.actor_id === user && !['close','update'].includes(prior.kind) &&
            !closed.has(parent), 'unauthorized amendment');
          if (kind === 'close') {
            closed.add(parent);
            active.delete(key(prior));
          }
        }
      }
      if (kind === 'interest' || kind === 'offer') {
        require(!active.has(key(e)) && (kind !== 'interest' || !parent), 'duplicate interest or offer');
        active.add(key(e));
      }
      seen.set(url,e);
    }
  }

  function check(previous, next, ids) {
    const identity = identities();
    if (previous != null) prefix(previous.credit.events, next.credit?.events);
    reviews(previous == null ? [] : previous.ledger.claims, next.ledger, ids, identity, next.credit);
    research(previous == null ? [] : previous.events, next.events, ids, identity);
    return true;
  }
  return Object.freeze({check, compareLedger, creditComments, resolveEdition, editionSha, sameCatalog});
})();

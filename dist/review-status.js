'use strict';
// Only publication authenticates comments and releases new review decisions.
window.FmrReviewStatus = (() => {
  const url = 'https://raw.githubusercontent.com/blakestone-x/Finish-Math-Responsibly/main/ledger/events.jsonl';
  let request, expires = 0;

  async function read() {
    const response = await fetch(url, {credentials:'omit', referrerPolicy:'no-referrer',
      cache:'no-store', redirect:'error', signal:AbortSignal.timeout(12000)});
    if (response.status !== 200 || !response.body) throw Error('Ledger unavailable');
    const decoder = new TextDecoder('utf-8', {fatal:true, ignoreBOM:true});
    let size = 0, text = '';
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > 4 * 1024 * 1024) throw Error('Ledger exceeds browser limit');
      text += decoder.decode(chunk, {stream:true});
    }
    return text + decoder.decode();
  }

  function describe({published, pending, challenges, affected}) {
    if (affected && !pending) return published
      ? 'For this problem, the ledger copy checked matches the review snapshot. Later changes are possible.'
      : 'Neither the ledger copy checked nor this snapshot contains receipts for this problem.';
    if (!pending) return published
      ? 'The public ledger copy checked matches this review snapshot. Later changes are possible.'
      : 'The public ledger copy checked and this snapshot both contain zero receipts.';
    const count = pending === 1 ? '1 receipt is' : pending + ' receipts are';
    const warning = challenges === 1 ? ' This includes a challenge.' :
      challenges ? ' This includes ' + challenges + ' challenges.' : '';
    const scope = affected ? 'For this problem, ' : 'Across all problems, ';
    return scope + count + ' missing from this snapshot compared with the ledger copy checked.' + warning +
      ' Review decisions shown here may be outdated. Check the ledger before citing them.';
  }

  function linkClaims(node, affected) {
    if (!affected?.length) return;
    const links = document.createElement('span');
    links.className = 'affected-claims';
    for (const {id, pending, challenges} of affected) {
      // IDs come from replayed issue receipts. Never follow a supplied URL.
      const link = document.createElement('a');
      link.href = 'https://github.com/blakestone-x/Finish-Math-Responsibly/issues/' + id.slice(4);
      link.rel = 'noreferrer';
      link.textContent = id;
      const row = document.createElement('span');
      row.append(link, ' · ' + pending + (pending === 1 ? ' missing receipt' : ' missing receipts'));
      if (challenges) row.append(' · ' + challenges + (challenges === 1 ? ' challenge' : ' challenges'));
      links.append(row);
    }
    node.append(links);
  }

  async function show(node, ledger, ids, problem, researchEvents) {
    if (!node) return;
    // Capture the displayed snapshot and element together. A remote catalog
    // update can intentionally leave an older form open while someone types.
    const status = node.querySelector('[role=status]');
    try {
      if (!request || Date.now() >= expires) {
        expires = Date.now() + 60000;
        request = read();
      }
      const text = await request;
      if (!node.isConnected) return;
      const result = FmrContinuity.compareLedger(ledger, text, ids, problem, researchEvents);
      node.classList.toggle('caution', result.pending > 0);
      status.textContent = describe(result);
      linkClaims(node, result.affected);
    } catch {
      if (!node.isConnected) return;
      node.classList.add('caution');
      status.textContent = 'Could not compare this snapshot with the public ledger. Check for later challenges or corrections before citing a decision.';
    }
  }
  return Object.freeze({show});
})();

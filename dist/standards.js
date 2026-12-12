'use strict';

// Resolve the app's rendering helpers at call time, regardless of script order.
window.FmrStandards = Object.freeze({
  render() {
    const guide = (path, label) => href(doc(path), label);
    const review = block('Two independent human reviews', `
      <p>Give the problem ID, permanent links and SHA-256 hashes for both statement and proof. Reviewers must be independent of the authors and each other.</p>
      <ol>
        <li><strong>Check the statement.</strong> Compare definitions, quantifiers, assumptions and exceptions with the source. Document a dated search for earlier results.</li>
        <li><strong>Check the argument.</strong> A second reviewer checks each step, repeats essential computations and publishes the reasoning.</li>
      </ol>
      <p>A steward checks both approvals for the same version and round. Only a proof or disproof assessed as new counts as <strong>verified</strong>. Other approved work is marked <strong>reviewed</strong>.</p>
      <div class="flex">
        ${href('#review', 'Review ledger', 'btn')}
        ${href(issue('review'), 'Write a review', 'btn')}
        <a class="btn" href="submit.html">Prepare a receipt</a>
      </div>`);

    const evidence = block('Evidence by method', entries([
      `<h3>Manuscript or counterexample</h3>
       <p>Justify each step and cite the results used. A counterexample must satisfy every hypothesis and contradict the conclusion.</p>`,
      `<h3>Formal proof</h3>
       <p>Check an independently prepared target. Pin the compiler and dependencies. Publish commands, logs and every axiom used. Reject placeholders and unreviewed assumptions.</p>
       <p class="small">${guide('docs/FORMAL.md', 'Lean replay')} · ${guide('docs/ATTESTATIONS.md', 'Mathlib evidence checks')}</p>`,
      `<h3>Certified computation</h3>
       <p>Justify coverage and arithmetic bounds. Publish the inputs, certificate, checker and hashes so others can repeat the computation.</p>
       <p class="small">${guide('docs/COMPUTATION.md', 'Ramsey certificate')} · ${guide('docs/CERTIFICATE.md', 'Fifth-power search')}</p>`
    ]));

    const challenges = block('Corrections and appeals', `
      <p>Cite the version and explain the gap or missing credit. A recorded challenge suspends verification. Changed files require a new claim and fresh reviews.</p>
      <p>An approved proof and disproof of the same problem and statement hash make it <strong>contested</strong>. It leaves the verified count.</p>
      <p>An appeal requires two uninvolved experts to agree and publish their reasons.</p>
      <div class="flex">${href(issue('correction'), 'Report an error', 'btn')}${href(issue('appeal'), 'Appeal a decision', 'btn')}</div>`);

    const examples = block('Try the checks', `
      <a class="btn primary" href="verify.html">${icon('check')} Open verification lab</a>
      ${entries([
        '<strong><a href="verify.html#euler">Which claim falls?</a></strong><p>A fifth-power identity cannot settle the case for exponents six and above.</p>',
        '<strong><a href="verify.html#ramsey">Why six points?</a></strong><p>Find a monochromatic triangle in each of 32,768 colorings.</p>',
        '<strong><a href="verify.html#lean">Reverse a list twice</a></strong><p>Inspect the target and a saved Lean 4 axiom report.</p>'
      ])}`);

    const principles = block('Equal standards', `
      <p>Reading, submitting and reviewing are free. No ads, paid priority or commercial influence on decisions.</p>
      <p>Human and AI-generated work face the same tests. A human submitter takes responsibility. Disclose tools and conflicts. Credit each contribution by role.</p>
      <p>A receipt records a submission. It cannot establish truth or priority.</p>
      <p class="small">${guide('PRINCIPLES.md', 'Principles')} · ${guide('docs/ATTRIBUTION.md', 'Attribution')} · ${guide('GOVERNANCE.md', 'Governance')}</p>`);

    const resources = block('Project resources', `
      <p>${guide('CONTRIBUTING.md', 'Contribution guide')} · ${guide('docs/REVIEWS.md', 'Review rules')} · ${guide('docs/AGENTS.md', 'Responsible AI use')}</p>
      <p>GitHub posts are public. Keep sensitive details private. ${guide('PRIVACY.md', 'Privacy')} · ${guide('CODE_OF_CONDUCT.md', 'Conduct')}</p>
      <p>${guide('docs/API.md', 'Data and API')} · ${guide('LICENSE', 'MIT software license')} · ${guide('NOTICE.md', 'Source credits and reuse terms')}</p>
      <details><summary>What source labels mean</summary>
        ${entries(Object.keys(statuses).map(key => badge(key) + '<p>' + esc(statuses[key][2]) + '</p>'))}
      </details>`);

    return intro('Review standards', 'Catalog labels reflect source reports. Local verification rests on public evidence for one exact claim.') +
      `<div class="layout"><div>${review}${evidence}${challenges}</div>
       <aside class="aside" aria-label="Examples and project policies">${examples}${principles}${resources}</aside></div>`;
  }
});

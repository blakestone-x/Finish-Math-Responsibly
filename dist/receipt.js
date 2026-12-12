/* Local-only submission builder. Canonical encoding is defined in tools/review.py. */
(() => {
  'use strict';
  const login = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/i;
  const kinds = ['proof', 'disproof', 'formalization', 'partial'];
  const repository = 'https://github.com/blakestone-x/Finish-Math-Responsibly';

  async function hash(bytes) {
    if (!globalThis.crypto?.subtle) throw new Error('Open this page over HTTPS to use local file hashing.');
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
  }

  function text(value, label) {
    if (typeof value !== 'string' || !value.trim() || [...value.trim()].length > 8000 ||
        /[\p{C}\p{Z}]/u.test(value.replaceAll(' ', ''))) {
      throw new Error(label + ' must contain 1–8,000 printable characters on a single line. Use ordinary spaces.');
    }
    return value;
  }

  function address(value, label) {
    text(value, label);
    let parsed;
    try { parsed = new URL(value); } catch { /* checked below */ }
    const authority = /^https:\/\/([^/?#]+)/i.exec(value)?.[1];
    if (!authority || !parsed?.hostname || parsed.port === '0' || authority.endsWith(':') ||
        authority.includes('@') || /[\s\\]/.test(value)) {
      throw new Error('Use a complete HTTPS address without credentials for ' + label.toLowerCase() + '.');
    }
    // Keep the original string. URL serialization would rewrite Unicode and default ports.
    return value;
  }

  function names(value, label) {
    const parts = value.split(/[,\s]+/).filter(Boolean);
    if (parts.some(name => !login.test(name))) throw new Error(label + ' must be GitHub usernames without @.');
    if (new Set(parts.map(name => name.toLowerCase())).size !== parts.length) {
      throw new Error('Remove repeated usernames from ' + label.toLowerCase() + '.');
    }
    return parts;
  }

  async function build(values, statementFile, artifactFile) {
    const {issue, actor, kind} = values;
    if (!/^[1-9][0-9]*$/.test(issue)) throw new Error('Enter the claim issue number without # or leading zeros.');
    if (!login.test(text(actor, 'Your username'))) throw new Error('Enter your GitHub username without @.');
    if (!kinds.includes(kind)) throw new Error('Choose a contribution type.');
    const participants = names(values.participants, 'Participants');
    if (!participants.some(name => name.toLowerCase() === actor.toLowerCase())) participants.unshift(actor);
    const event = {
      type: 'submit', id: 'FMR-' + issue, actor, round: 1, kind, participants,
      conflicts: names(values.conflicts, 'Conflicts'),
      problem: text(values.problem, 'Problem ID'), title: text(values.title, 'Claim title'),
      credits: text(values.credits, 'Credits'), ai: text(values.ai, 'AI disclosure'),
      statement: address(values.statement, 'Statement link'),
      artifact: address(values.artifact, 'Artifact link')
    };
    for (const [key, file] of [['statement', statementFile], ['artifact', artifactFile]]) {
      if (!file) throw new Error('Choose the ' + key + ' file to hash.');
      event[key + '_sha256'] = await hash(await file.arrayBuffer());
    }
    // Only fixed ASCII keys occur here. Arrays retain order. Values keep their exact Unicode.
    const json = JSON.stringify(event, Object.keys(event).sort());
    const digest = await hash(new TextEncoder().encode(json));
    const comment = ['FMR v1 ' + digest, '', '```json', json, '```'].join('\n');
    if ([...comment].length > 60000) throw new Error('Shorten the receipt to 60,000 characters or fewer.');
    return {event, json, comment};
  }

  function buildReceiptForm(container, {id = '', title = '', project = repository} = {}) {
    function add(parent, tag, value = '', cls = '') {
      const element = document.createElement(tag);
      element.className = cls;
      element.textContent = value;
      parent.append(element);
      return element;
    }
    function link(parent, label, href) {
      const anchor = add(parent, 'a', label);
      anchor.href = href;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      return anchor;
    }
    const base = /^https:\/\/github\.com\/[a-z0-9-]+\/[a-z0-9_.-]+\/?$/i.test(project)
      ? project.replace(/\/$/, '') : repository;
    const root = add(container, 'section', '', 'receipt-builder');
    add(root, 'h2', 'Prepare a submission receipt');
    const intro = add(root, 'p', 'Start with an existing claim issue or ');
    link(intro, 'open a claim on GitHub', base + '/issues/new?template=proof.yml');
    intro.append('. After GitHub assigns a number, enter it below.');
    add(root, 'p', 'Files stay on this device. Posting the comment makes the form details, links and file hashes public. Keep private information and secret links out of the form.', 'rb-privacy');
    const form = add(root, 'form');
    form.autocomplete = 'off';
    const fields = {};
    function group(heading) {
      const fieldset = add(form, 'fieldset');
      add(fieldset, 'legend', heading);
      return add(fieldset, 'div', '', 'rb-grid');
    }
    function field(group, key, caption, hint = '', type = 'text', wide = false) {
      const label = add(group, 'label', caption, wide ? 'rb-wide' : '');
      const input = fields[key] = add(label, type === 'select' ? 'select' : 'input');
      if (type === 'select') {
        for (const kind of kinds) {
          add(input, 'option', kind[0].toUpperCase() + kind.slice(1)).value = kind;
        }
      } else {
        input.type = type;
        input.placeholder = hint;
        input.required = !['participants', 'conflicts'].includes(key);
        input.spellcheck = false;
      }
      return input;
    }
    const claim = group('1. Identify the claim');
    field(claim, 'problem', 'Problem ID').value = id;
    field(claim, 'issue', 'GitHub issue number', 'Number only').inputMode = 'numeric';
    field(claim, 'title', 'Claim title').value = title;
    field(claim, 'kind', 'Contribution type', '', 'select');

    const people = group('2. Credit the contributors');
    field(people, 'actor', 'Your GitHub username', 'Without @');
    field(people, 'ai', 'AI disclosure', 'Models and roles, or none');
    field(people, 'participants', 'Other contributors (optional)', 'Comma-separated usernames');
    field(people, 'conflicts', 'Conflicted reviewers (optional)', 'Comma-separated usernames');
    field(people, 'credits', 'Credits and contributions', 'Source, authors, roles, earlier work and licenses', 'text', true);
    add(people, 'p', 'Your username is included automatically. Credit people without GitHub accounts by name and role.', 'rb-wide');

    const files = group('3. Match the exact files');
    add(files, 'p', 'Use permanent public links to fixed versions. Select the same files here to calculate SHA-256 locally. Check that the linked bytes match before posting.', 'rb-wide');
    for (const key of ['statement', 'artifact']) {
      const name = key === 'statement' ? 'Statement' : 'Artifact';
      field(files, key, name + ' link', 'https://…', 'url');
      field(files, key + 'File', name + ' file', '', 'file');
    }
    const generate = add(form, 'button', 'Generate receipt', 'primary');
    generate.type = 'submit';
    const status = add(root, 'p', '', 'rb-status');
    status.setAttribute('role', 'status');
    const output = add(root, 'section', '', 'rb-result');
    output.hidden = true;
    add(output, 'h3', 'Public comment');
    const preview = add(output, 'textarea');
    preview.readOnly = true;
    preview.spellcheck = false;
    preview.setAttribute('aria-label', 'Complete GitHub comment');
    const actions = add(output, 'div', '', 'rb-actions');
    const copy = add(actions, 'button', 'Copy comment', 'primary');
    const download = add(actions, 'button', 'Download event.json');
    const post = link(actions, 'Open claim issue ↗', base);
    post.className = 'btn';
    add(output, 'p', 'Inspect the entire comment. Paste it unchanged into a new comment on the original issue using the named account. Keep the comment unedited. Save its permalink for the ledger.');
    link(output, 'How to record your receipt', base + '/blob/main/docs/REVIEWS.md');

    let version = 0, result;
    function invalidate() {
      ++version;
      result = null;
      output.hidden = true;
      preview.value = '';
      generate.disabled = false;
      status.textContent = '';
      status.classList.remove('rb-error');
    }
    form.addEventListener('input', invalidate);
    form.addEventListener('change', invalidate);
    form.addEventListener('submit', async e => {
      e.preventDefault();
      invalidate();
      const current = version;
      generate.disabled = true;
      status.textContent = 'Calculating local file hashes…';
      try {
        const values = Object.fromEntries(Object.entries(fields).filter(([, el]) => el.type !== 'file')
          .map(([key, el]) => [key, el.value]));
        const receipt = await build(values, fields.statementFile.files[0], fields.artifactFile.files[0]);
        if (current !== version) return;
        result = receipt;
        preview.value = result.comment;
        post.href = base + '/issues/' + values.issue + '#new_comment_field';
        output.hidden = false;
        status.textContent = 'Receipt ready for review. Nothing has been posted.';
        preview.focus();
      } catch (error) {
        if (current !== version) return;
        status.textContent = error.message;
        status.classList.add('rb-error');
      } finally {
        if (current === version) generate.disabled = false;
      }
    });
    copy.addEventListener('click', async () => {
      const current = result;
      if (!current) return;
      try {
        await navigator.clipboard.writeText(current.comment);
        if (current === result) status.textContent = 'Comment copied.';
      } catch {
        if (current !== result) return;
        preview.focus();
        preview.select();
        status.textContent = 'Comment selected. Use your device’s Copy command.';
      }
    });
    download.addEventListener('click', () => {
      if (!result) return;
      const url = URL.createObjectURL(new Blob([result.json + '\n'], {type: 'application/json'}));
      const anchor = add(output, 'a');
      anchor.download = 'event.json';
      anchor.href = url;
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    });
    return root;
  }

  if (typeof window !== 'undefined') window.buildReceiptForm = buildReceiptForm;
  if (typeof module !== 'undefined') module.exports = {build};
})();

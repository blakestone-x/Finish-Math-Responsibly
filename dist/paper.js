'use strict';
(() => {
  const repository = 'blakestone-x/math';
  const maxBytes = 2 * 1024 * 1024;
  const active = new WeakMap();
  class ReaderError extends Error {}

  function make(tag, cls = '', text = '') {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    return el;
  }

  function link(href, text) {
    const el = make('a', '', text);
    el.href = href;
    el.rel = 'noopener noreferrer';
    el.target = '_blank';
    return el;
  }

  function button(text, onClick) {
    const el = make('button', '', text);
    el.type = 'button';
    el.addEventListener('click', onClick);
    return el;
  }

  function locations({revision, path, sha256, size}) {
    if (typeof revision !== 'string' || !/^[0-9a-f]{40}$/i.test(revision) ||
        typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(sha256) ||
        !Number.isSafeInteger(size) || size < 0 ||
        typeof path !== 'string' || path.length > 2048 || /[\\\x00-\x1f\x7f]/.test(path) ||
        path.split('/').some(part => !part || part === '.' || part === '..')) {
      throw new ReaderError('The archive entry is missing a valid path, revision, byte count or SHA-256 digest.');
    }
    const encoded = path.split('/').map(encodeURIComponent).join('/');
    const root = 'https://github.com/' + repository + '/blob/' + revision + '/';
    return {root, github:root + encoded,
      raw:'https://raw.githubusercontent.com/' + repository + '/' + revision + '/' + encoded};
  }

  // Resolve authored relative links against GitHub, never the index or an unpinned branch.
  function destination(value, urls) {
    if (/[\s\\\x00-\x1f\x7f]/.test(value) || value.startsWith('//')) return;
    try {
      if (/^[a-z][a-z0-9+.-]*:/i.test(value)) {
        if (!/^https:\/\//i.test(value)) return;
        const url = new URL(value);
        if (!url.username && !url.password) return url.href;
        return;
      }
      const url = new URL(value.startsWith('/') ? urls.root + value.slice(1) : value, urls.github);
      if (!url.href.startsWith(urls.root) || /%(?:25|2f|5c)/i.test(url.pathname)) return;
      return url.pathname.endsWith('/') ? url.href.replace('/blob/', '/tree/') : url.href;
    } catch { /* A malformed link stays visible as text. */ }
  }

  async function readBytes(url, size, signal) {
    const response = await fetch(url, {
      signal, credentials:'omit', redirect:'error', mode:'cors', referrerPolicy:'no-referrer'
    });
    if (!response.ok) throw new ReaderError('GitHub returned HTTP ' + response.status + ' for this revision.');
    if (!response.body) throw new ReaderError('GitHub returned no file data.');
    // Bound the decoded stream even if Content-Length is missing or describes compressed bytes.
    const bytes = new Uint8Array(size);
    const reader = response.body.getReader();
    let offset = 0;
    for (;;) {
      const {done, value} = await reader.read();
      if (done && offset === size) return bytes;
      if (done || offset + value.byteLength > size) {
        throw new ReaderError('The file size differs from the archive. The contents have been withheld.');
      }
      bytes.set(value, offset);
      offset += value.byteLength;
    }
  }

  async function checkBytes(bytes, expected) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const actual = Array.from(digest, x => x.toString(16).padStart(2, '0')).join('');
    if (actual !== expected.toLowerCase()) {
      throw new ReaderError('SHA-256 mismatch. The downloaded file differs from the archive and cannot be displayed.');
    }
  }

  async function pdf(entry) {
    const file={...entry};
    const urls=locations(file);
    if (!/\.pdf$/i.test(file.path) || file.size>32*1024*1024) throw new ReaderError('Unsupported PDF size or path.');
    const bytes=await readBytes(urls.raw,file.size,AbortSignal.timeout(25000));
    await checkBytes(bytes,file.sha256);
    if (new TextDecoder().decode(bytes.slice(0,5)) !== '%PDF-') throw new ReaderError('Invalid PDF header.');
    return bytes;
  }

  async function verify(bytes,expected) {
    await checkBytes(bytes,expected);
    try {
      return new TextDecoder('utf-8', {fatal:true}).decode(bytes);
    } catch {
      throw new ReaderError('The file matches the archive but cannot be read as UTF-8 text.');
    }
  }

  function formula(token, state) {
    const display = token.startsWith('$$') || token.startsWith('\\[');
    const width = !display && token.startsWith('$') ? 1 : 2;
    const tex = token.slice(width, -width).trim();
    const el = make('span', display ? 'paper-equation' : 'paper-inline');
    // KaTeX replaces some disabled extensions with just a command name. Keep their full text.
    if (!/\\(?:href|url|includegraphics|html[a-z]+)\b/i.test(tex) && tex.length <= 2048 &&
        ++state.formulas <= 512 && (state.mathChars += tex.length) <= 32768) {
      try {
        window.katex.render(tex, el, {
          displayMode:display, output:'mathml', throwOnError:true, trust:false,
          strict:'error', maxExpand:300, maxSize:6
        });
        return el;
      } catch { /* A missing renderer or unsupported command leaves the original expression. */ }
    }
    el.replaceChildren(make('code', '', token));
    return el;
  }

  // A deliberately small Markdown dialect. No source HTML, embedded media or code execution.
  function inline(parent, text, state, depth = 0, links = true) {
    if (depth > 2) return parent.append(text);
    const pattern = /`[^`\n]+`|\\[$*]|\\\[[\s\S]{1,4096}?\\\]|\$\$[\s\S]{1,4096}?\$\$|\\\([\s\S]{1,2048}?\\\)|\$[^$]{1,2048}\$|\[([^\]\n]{1,512})\]\(((?:[^()\s]|\([^()\s]{1,128}\)){1,2048})\)|\*\*[^\n]{1,1024}?\*\*|\*(?![\s*])[^*\n]{1,512}\*/g;
    let cursor = 0;
    for (const match of text.matchAll(pattern)) {
      if (++state.tokens > 6000) throw new RangeError();
      const [token, label, href] = match;
      if (match.index > cursor) parent.append(text.slice(cursor, match.index));
      cursor = match.index + token.length;
      if (token[0] === '`') {
        parent.append(make('code', '', token.slice(1, -1)));
      } else if (token[0] === '[') {
        const url = links && destination(href, state.urls);
        if (!url) {
          parent.append(token);
          continue;
        }
        const a = link(url);
        inline(a, label, state, depth + 1, false);
        parent.append(a);
      } else if (token[0] === '*') {
        const bold = token.startsWith('**'), width = bold ? 2 : 1;
        const emphasis = make(bold ? 'strong' : 'em');
        inline(emphasis, token.slice(width, -width), state, depth + 1, links);
        parent.append(emphasis);
      } else if (token === '\\$' || token === '\\*') {
        parent.append(token[1]);
      } else {
        parent.append(formula(token, state));
      }
    }
    if (cursor < text.length) parent.append(text.slice(cursor));
  }

  // Protect bars used for absolute values, divisibility and other formula or code content.
  function cells(line) {
    const parts = line.trim().slice(1, -1).split(/(`[^`]+`|\\\(.{1,2048}?\\\)|\$[^$]+\$|\\\||\|)/);
    const result = [''];
    for (const part of parts) {
      if (part === '|') result.push('');
      else result[result.length - 1] += part === '\\|' ? '|' : part;
    }
    return result.map(v => v.trim());
  }

  function table(lines, start, parent, state) {
    const wrap = make('div', 'paper-table'), table = make('table');
    wrap.tabIndex = 0;
    wrap.setAttribute('role', 'region');
    wrap.setAttribute('aria-label', 'Table');
    const head = make('thead'), body = make('tbody');
    table.append(head, body);
    wrap.append(table);
    let i = start;
    while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
      if (i !== start + 1) {
        const row = make('tr');
        for (const value of cells(lines[i])) {
          if (++state.tokens > 6000) throw new RangeError();
          const cell = make(i === start ? 'th' : 'td');
          if (i === start) cell.scope = 'col';
          inline(cell, value, state);
          row.append(cell);
        }
        (i === start ? head : body).append(row);
      }
      i++;
    }
    parent.append(wrap);
    return i;
  }

  function markdown(text, urls) {
    const body = make('article', 'paper-reading');
    const state = {urls, tokens:0, formulas:0, mathChars:0};
    const lines = text.split(/\r\n?|\n/);
    if (lines.length > 2048 || lines.some(line => line.length > 4096)) return null;
    const item = /^([-*+]|\d{1,7}[.)])\s+(.+)$/;
    let list = null, paragraph = [];
    function flush() {
      if (!paragraph.length) return;
      const p = make('p');
      inline(p, paragraph.join('\n'), state);
      body.append(p);
      paragraph = [];
    }
    for (let i = 0; i < lines.length;) {
      // Preserve aligned derivations and indented replay commands, including shell dollar signs.
      if ((!i || !lines[i - 1].trim()) && /^(?: {4}|\t)/.test(lines[i])) {
        flush();
        list = null;
        const code = [];
        while (i < lines.length && /^(?: {4}|\t)/.test(lines[i])) {
          code.push(lines[i++].replace(/^(?: {4}|\t)/, ''));
        }
        body.append(make('pre', '', code.join('\n')));
        continue;
      }
      const line = lines[i++].trim();
      const heading = /^(#{1,6})\s+(.+)$/.exec(line);
      const fence = /^(`{3,}|~{3,})/.exec(line);
      const bullet = item.exec(line);
      const grid = /^\|.*\|$/.test(line) && /^\s*\|(?:\s*:?-+:?\s*\|)+\s*$/.test(lines[i]);
      const rule = /^(?:-{3,}|\*{3,})$/.test(line);
      const display = line.startsWith('$$') || line.startsWith('\\[');
      const quote = line.startsWith('> ');
      if (line && !(heading || fence || bullet || grid || rule || display || quote)) {
        paragraph.push(line);
        list = null;
        continue;
      }
      flush();
      if (!bullet) list = null;
      if (!line) continue;
      if (fence) {
        const code = [];
        while (i < lines.length && !lines[i].trim().startsWith(fence[1])) code.push(lines[i++]);
        i++;
        body.append(make('pre', '', code.join('\n')));
      } else if (heading) {
        const title = make('h' + Math.min(6, heading[1].length + 1));
        inline(title, heading[2], state);
        body.append(title);
      } else if (bullet) {
        const ordered = /^\d/.test(bullet[1]);
        const tag = ordered ? 'ol' : 'ul';
        if (list?.localName !== tag) {
          list = make(tag);
          if (ordered) list.start = parseInt(bullet[1], 10);
          body.append(list);
        }
        const li = make('li');
        inline(li, bullet[2], state);
        list.append(li);
      } else if (grid) {
        i = table(lines, i - 1, body, state);
      } else if (rule) {
        body.append(make('hr'));
      } else if (display) {
        const end = line[0] === '$' ? '$$' : '\\]';
        const start = i - 1;
        if (!line.includes(end, 2)) {
          while (i < lines.length && lines[i].trim() && !lines[i++].includes(end)) {}
        }
        inline(body, lines.slice(start, i).join('\n'), state);
      } else {
        const block = make('blockquote');
        inline(block, line.slice(2), state);
        body.append(block);
      }
    }
    flush();
    return body;
  }

  function show(view, tools, status, file, urls, text) {
    const source = make('pre', 'paper-source', text);
    source.tabIndex = 0;
    source.setAttribute('aria-label', 'File source');
    const md = /\.md$/i.test(file.path);
    let reading;
    if (md && file.size <= 128 * 1024) {
      try { reading = markdown(text, urls); } catch { /* Keep large or complex files readable. */ }
    }
    status.textContent = 'SHA-256 matches the archive';
    status.className = 'paper-match';
    if (!text) {
      view.append(make('p', 'paper-note', 'This file is empty.'));
    } else if (reading) {
      const controls = make('div', 'paper-mode');
      controls.setAttribute('role', 'group');
      controls.setAttribute('aria-label', 'Reading mode');
      function select(raw) {
        read.setAttribute('aria-pressed', String(!raw));
        code.setAttribute('aria-pressed', String(raw));
        view.replaceChildren(raw ? source : reading);
      }
      const read = button('Read', () => select(false));
      const code = button('Source', () => select(true));
      controls.append(read, code);
      tools.prepend(controls);
      select(false);
    } else {
      if (md) view.append(make('p', 'paper-note', 'Showing the original Markdown because this file exceeds the formatting limits.'));
      const wrap = button('Wrap lines', () => {
        wrap.setAttribute('aria-pressed', String(!source.classList.toggle('paper-nowrap')));
      });
      wrap.setAttribute('aria-pressed', 'true');
      tools.prepend(wrap);
      view.append(source);
    }
  }

  async function open(container, entry) {
    active.get(container)?.abort();
    const controller = new AbortController();
    active.set(container, controller);
    const file = {...entry};
    const root = make('section', 'paper');
    root.setAttribute('aria-label', 'File reader');
    const bar = make('div', 'paper-bar'), tools = make('div', 'paper-tools');
    const status = make('span', 'paper-status', 'Fetching the file and checking its SHA-256 digest…');
    status.setAttribute('role', 'status');
    const view = make('div', 'paper-view');
    view.setAttribute('aria-busy', 'true');
    root.append(bar, view);
    container.replaceChildren(root);
    const current = () => active.get(container) === controller && root.parentNode === container;
    let timer;
    try {
      const urls = locations(file);
      const info = make('div', 'paper-info');
      info.append(make('code', '', file.path), status);
      tools.append(link(urls.github, 'GitHub'), link(urls.raw, 'Raw file'));
      bar.append(info, tools);
      if (!/\.(md|tex|lean|txt)$/i.test(file.path)) throw new ReaderError('This file format is available on GitHub only.');
      if (file.size > maxBytes) throw new ReaderError('This file exceeds the 2 MiB reading limit. Use the GitHub link to open it.');
      if (!globalThis.crypto?.subtle) throw new ReaderError('SHA-256 verification requires a browser with Web Crypto on a secure connection.');
      timer = setTimeout(() => controller.abort(), 20000);
      const bytes = await readBytes(urls.raw, file.size, controller.signal);
      if (!current()) return false;
      const text = await verify(bytes, file.sha256);
      if (!current()) return false;
      show(view, tools, status, file, urls, text);
      return true;
    } catch (error) {
      if (!current()) return false;
      const message = error instanceof ReaderError ? error.message :
        controller.signal.aborted ? 'The request timed out. Try again or open the file on GitHub.' :
          'Could not load the file from GitHub. Check your connection or open it on GitHub.';
      controller.abort();
      status.textContent = '';
      const note = make('p', 'paper-error', message);
      note.setAttribute('role', 'alert');
      if (timer) note.append(button('Try again', () => open(container, file)));
      view.replaceChildren(note);
      return false;
    } finally {
      clearTimeout(timer);
      view.setAttribute('aria-busy', 'false');
      if (active.get(container) === controller) active.delete(container);
    }
  }

  window.FmrPaper = Object.freeze({open,pdf});
})();

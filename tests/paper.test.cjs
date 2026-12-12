'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {createHash, webcrypto} = require('node:crypto');
const {runInNewContext} = require('node:vm');
const moduleSource = readFileSync(require.resolve('../dist/paper.js'), 'utf8');
const katexSource = readFileSync(require.resolve('../dist/vendor/katex.min.js'), 'utf8');
const revision = 'a'.repeat(40);
const github = 'https://github.com/blakestone-x/math/blob/' + revision + '/';
const raw = 'https://raw.githubusercontent.com/blakestone-x/math/' + revision + '/';

// A small DOM surface for exercising the reader and the actual bundled KaTeX renderer.
class Element {
  constructor(tag) {
    this.localName = tag;
    this.childNodes = [];
    this.attrs = {};
    this.style = {};
    this.className = '';
    this.classList = {toggle:name => {
      const classes = new Set(this.className.split(' '));
      if (!classes.delete(name)) classes.add(name);
      this.className = Array.from(classes).join(' ');
      return classes.has(name);
    }};
  }
  set innerHTML(_) { throw new Error('No HTML injection allowed'); }
  set textContent(text) { this.replaceChildren(text); }
  get textContent() { return this.childNodes.map(n => n.textContent ?? n).join(''); }
  setAttribute(key, value) { this.attrs[key] = String(value); }
  appendChild(node) {
    if (typeof node !== 'string') node.parentNode = this;
    this.childNodes.push(node);
    return node;
  }
  append(...nodes) { nodes.forEach(node => this.appendChild(node)); }
  prepend(node) { node.parentNode = this; this.childNodes.unshift(node); }
  replaceChildren(...nodes) {
    for (const n of this.childNodes) if (typeof n !== 'string') n.parentNode = null;
    this.childNodes = [];
    this.append(...nodes);
  }
  addEventListener(event, fn) { this[event] = fn; }
  all(tag) {
    return this.childNodes.flatMap(n => n instanceof Element ?
      [...(n.localName === tag ? [n] : []), ...n.all(tag)] : []);
  }
  button(name) { return this.all('button').find(n => n.textContent === name); }
}
const document = {
  compatMode:'CSS1Compat',
  createElement:tag => new Element(tag),
  createElementNS:(ns, tag) => new Element(tag),
  createDocumentFragment:() => new Element('fragment'),
  createTextNode:text => String(text)
};
const window = {};
runInNewContext(katexSource, {window, self:window, document});

function metadata(payload, path = 'A/notes/proof.md') {
  return {revision, path, size:Buffer.byteLength(payload),
    sha256:createHash('sha256').update(payload).digest('hex')};
}
function fixture(payload, options = {}) {
  const container = new Element('div'), calls = [];
  const fetch = async (url, init) => {
    calls.push({url, init});
    return options.fetch ? options.fetch(url, init) : new Response(payload);
  };
  const app = {katex:window.katex};
  runInNewContext(moduleSource, {window:app, document, URL, fetch, AbortController,
    setTimeout, clearTimeout, TextDecoder, AbortSignal, crypto:webcrypto, ...options.globals});
  const open = (file = metadata(payload)) => app.FmrPaper.open(container, file);
  return {container, calls, open, pdf:app.FmrPaper.pdf};
}

test('loads only on demand, pins and encodes file URLs and preserves the exact Markdown source', async () => {
  const text = '# π and primes\r\n\r\nA **result** for $x^2$ and \\(y\\).\r\n\r\n$$\r\n\\frac12\r\n$$\r\n\\[a+b\\]\r\n';
  const {container, calls, open} = fixture(text);
  assert.equal(calls.length, 0);
  assert.equal(await open(metadata(text, 'A/π #1.md')), true);
  assert.equal(calls[0].url, raw + 'A/%CF%80%20%231.md');
  assert.equal(calls[0].init.credentials, 'omit');
  assert.equal(calls[0].init.redirect, 'error');
  assert.equal(calls[0].init.referrerPolicy, 'no-referrer');
  assert.equal(container.all('h2')[0].textContent, 'π and primes');
  assert.equal(container.all('strong')[0].textContent, 'result');
  assert.equal(container.all('math').length, 4);
  assert.equal(container.all('math').filter(n => n.attrs.display === 'block').length, 2);
  assert.equal(container.all('mfrac').length, 1);
  assert.match(container.textContent, /SHA-256 matches/);
  const source = container.button('Source'), read = container.button('Read');
  source.click();
  assert.equal(source.attrs['aria-pressed'], 'true');
  assert.equal(container.all('pre')[0].textContent, text);
  assert.equal(container.all('math').length, 0);
  read.click();
  assert.equal(read.attrs['aria-pressed'], 'true');
  assert.equal(container.all('math').length, 4);
  assert.equal(calls.length, 1);
});

test('retains tables, lists, fenced code, mathematical bars and fallback math as inert content', async () => {
  const text = [
    '## Checks', '* first', '* second', '', '| A | B |', '|---|---:|',
    '| $|x|$ | \\(y\\) |', '| `x|y` | 4 |', '', '```js', '<script>$x$</script>', '```',
    '', '    for b in $(seq 1 13); do', '      echo "$b"', '    done', '',
    '$\\invalidcommand{x}$ and $\\href{https://example.org/}{click}$', '<iframe src="https://example.org/">'
  ].join('\n');
  const {open, container} = fixture(text);
  assert.equal(await open(), true);
  assert.equal(container.all('li').length, 2);
  assert.equal(container.all('th').length, 2);
  assert.equal(container.all('td').length, 4);
  assert.equal(container.all('math').length, 2);
  assert.equal(container.all('pre')[0].textContent, '<script>$x$</script>');
  assert.equal(container.all('pre')[1].textContent, 'for b in $(seq 1 13); do\n  echo "$b"\ndone');
  assert.equal(container.all('script').length + container.all('iframe').length, 0);
  assert.equal(container.all('a').length, 2);
  assert.match(container.textContent, /\\invalidcommand/);
});

test('pins relative references and keeps unsafe link targets and image embeds inert', async () => {
  const text = [
    '[check](../verify.py#L1) [current](#part) [proof](/results/one.pdf) [dir](../)',
    '[OEIS](https://oeis.org/A000001) ![diagram](plot.svg) [journal](https://doi.org/10.1016/0097-3165(91)90074-Q)',
    '[bad](javascript:evil) [bad](data:text/plain,hi) [bad](//other.example)',
    '[bad](../../../outside.md) [bad](%2e%2e/%2e%2e/%2e%2e/file.md) [bad](..%2F..%2Ffile)',
    '[bad](https://alice:secret@example.org/) [bad](http://example.org/)'
  ].join('\n');
  const {open, container, calls} = fixture(text);
  assert.equal(await open(), true);
  const links = container.all('a');
  assert.deepEqual(links.map(a => a.href), [
    github + 'A/notes/proof.md', raw + 'A/notes/proof.md', github + 'A/verify.py#L1',
    github + 'A/notes/proof.md#part', github + 'results/one.pdf',
    github.replace('/blob/', '/tree/') + 'A/', 'https://oeis.org/A000001', github + 'A/notes/plot.svg',
    'https://doi.org/10.1016/0097-3165(91)90074-Q'
  ]);
  assert.ok(links.every(a => a.rel === 'noopener noreferrer'));
  assert.equal(container.all('img').length, 0);
  assert.equal(calls.length, 1);
});

test('TeX, Lean and plain text are displayed verbatim and never treated as markup', async () => {
  const text = '# Title\n$x$ <script>alert()</script>\n[link](a.md)';
  const {open, container} = fixture(text);
  for (const ext of ['tex', 'lean', 'txt']) {
    assert.equal(await open(metadata(text, 'source.' + ext)), true);
    assert.equal(container.all('pre')[0].textContent, text);
    assert.equal(container.all('math').length + container.all('script').length, 0);
    assert.equal(container.all('a').length, 2);
    const wrap = container.button('Wrap lines');
    wrap.click();
    assert.equal(wrap.attrs['aria-pressed'], 'false');
  }
});

test('bounded Markdown rendering falls back to the complete source without weakening the hash check', async () => {
  for (const text of ['# Heading\n'.repeat(14000), 'x'.repeat(4097), ('`x` '.repeat(600) + '\n').repeat(11)]) {
    const {open, container} = fixture(text);
    assert.equal(await open(), true);
    assert.match(container.textContent, /SHA-256 matches/);
    assert.equal(container.all('pre')[0].textContent, text);
    assert.equal(container.all('article').length, 0);
  }
  const empty = fixture('');
  assert.equal(await empty.open(), true);
  assert.match(empty.container.textContent, /file is empty/);
});

test('rejects invalid or excessive entries before network access', async () => {
  const {open, container, calls} = fixture('x');
  for (const bad of [{revision:'main'}, {sha256:'0'.repeat(63)}, {size:-1}, {size:'1'},
    {size:2*1024*1024+1}, {path:'a/../b.md'}, {path:'/absolute.txt'}, {path:'a\\b.md'},
    {path:'a//b.md'}, {path:'a.py'}]) {
    assert.equal(await open({...metadata('x'), ...bad}), false);
    assert.equal(container.all('p')[0].attrs.role, 'alert');
  }
  assert.equal(calls.length, 0);
});

test('never displays unverified or undecodable bytes, including excess chunks after the expected length', async () => {
  const text = 'untrusted bytes';
  for (const [wanted, pattern] of [
    ['a'.repeat(text.length), /SHA-256 mismatch/], [text + 'x', /file size/], ['x', /file size/]
  ]) {
    const {open, container} = fixture(text);
    assert.equal(await open(metadata(wanted)), false);
    assert.match(container.textContent, pattern);
    assert.doesNotMatch(container.textContent, /untrusted bytes/);
    assert.ok(container.button('Try again'));
  }
  const excess = fixture(text, {fetch:() => new Response(new ReadableStream({start(stream) {
    stream.enqueue(Buffer.from(text));
    stream.enqueue(Buffer.from('extra'));
    stream.close();
  }}))});
  assert.equal(await excess.open(), false);
  assert.match(excess.container.textContent, /file size/);
  const malformed = fixture(Buffer.from([0xff]));
  assert.equal(await malformed.open(), false);
  assert.match(malformed.container.textContent, /UTF-8/);
});

test('recovers from HTTP errors and retains links when Web Crypto is unavailable', async () => {
  let count = 0;
  const {open, container} = fixture('valid', {fetch:() =>
    ++count === 1 ? new Response('', {status:404}) : new Response('valid')});
  assert.equal(await open(), false);
  assert.match(container.textContent, /HTTP 404/);
  assert.equal(await container.button('Try again').click(), true);
  assert.equal(container.all('article')[0].textContent, 'valid');
  const insecure = fixture('x', {globals:{crypto:undefined}});
  assert.equal(await insecure.open(), false);
  assert.match(insecure.container.textContent, /Web Crypto/);
  assert.equal(insecure.container.all('a').length, 2);
  assert.equal(insecure.calls.length, 0);
});

test('a superseded request cannot replace the newer selection even when fetch ignores abort', async () => {
  let release;
  const first = new Promise(resolve => { release = resolve; });
  const {open, container, calls} = fixture('x', {
    fetch:url => url.endsWith('old.md') ? first : new Response('# Latest')
  });
  const older = open(metadata('# Old', 'old.md'));
  assert.equal(await open(metadata('# Latest', 'new.md')), true);
  assert.equal(calls[0].init.signal.aborted, true);
  release(new Response('# Old'));
  assert.equal(await older, false);
  assert.equal(container.all('h2')[0].textContent, 'Latest');
});

test('timeout aborts the download and leaves GitHub and retry actions available', async () => {
  let expire;
  const {open, container} = fixture('x', {
    globals:{setTimeout:handler => { expire = handler; return 1; }, clearTimeout() {}},
    fetch:(_, {signal}) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
    })
  });
  const pending = open();
  expire();
  assert.equal(await pending, false);
  assert.match(container.textContent, /timed out/);
  assert.equal(container.all('a')[0].href, github + 'A/notes/proof.md');
  assert.ok(container.button('Try again'));
});

test('a PDF needs its own matching digest, length, type and signature',async()=>{
  const bytes='%PDF-1.4 synthetic header';
  const f=metadata(bytes,'A/manuscript.pdf');
  const {pdf,calls}=fixture(bytes);
  assert.equal(Buffer.from(await pdf(f)).toString(),bytes);
  assert.equal(calls[0].url,raw+f.path);
  await assert.rejects(pdf({...f,sha256:'0'.repeat(64)}),/mismatch/);
  await assert.rejects(pdf({...f,path:'A/other.html'}),/Unsupported/);
  await assert.rejects(fixture('no').pdf(metadata('no','A/fake.pdf')),/header/);
});

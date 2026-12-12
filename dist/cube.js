'use strict';
window.FmrCube = (() => {
  const html = () => `
  <div class="fmr-cube" role="group" aria-label="Hadamard block and permutation diagonal">
    <div class="fc-head">
      <div><h3>One small block, two different bounds</h3>
      <p>Increase the tensor power to see how the best diagonal falls behind the score.</p></div>
      <label>Tensor power <i>k</i>
        <select data-fc="power"><option>1</option><option selected>2</option><option>3</option></select>
      </label>
    </div>
    <div class="fc-grid">
      <figure>
        <svg data-fc="matrix" xmlns="http://www.w3.org/2000/svg" role="img" preserveAspectRatio="xMidYMid meet">
          <rect width="100%" height="100%" class="fc-neg"></rect>
          <path data-fc="cells" class="fc-pos"></path>
          <path data-fc="plus" class="fc-mark-light"></path>
          <path data-fc="minus" class="fc-mark-dark"></path>
          <path data-fc="grid" class="fc-lines"></path>
          <path data-fc="outline" class="fc-outline"></path>
          <path data-fc="selected" class="fc-picked"></path>
        </svg>
        <figcaption>
          <span><b class="fc-key fc-pos">+</b><span data-fc="pos"></span></span>
          <span><b class="fc-key fc-neg">−</b><span data-fc="neg"></span></span>
          <span><b class="fc-key fc-sample" aria-hidden="true"></b>Selected diagonal</span>
        </figcaption>
        <label class="fc-slider">Cyclic column shift <output data-fc="offset"></output>
          <input aria-label="Cyclic column shift within the block" data-fc="shift" type="range" min="0" step="1" max="15" value="0">
        </label>
        <p data-fc="sample"></p>
      </figure>
      <div class="fc-notes">
        <h4 data-fc="size"></h4>
        <p data-fc="space"></p>
        <p>Start with <i>B</i> = <i>J</i>₄/2 − <i>I</i>₄, where <i>J</i>₄ is all ones. Its rows are orthonormal and sum to one. Both properties survive in the tensor power <i>H</i> = <i>B</i><sup>⊗<i>k</i></sup>.</p>
        <div class="fc-value"><span>Score lower bound</span><strong data-fc="score"></strong></div>
        <p>The score averages the absolute product of output coordinates over uniform sign inputs. When the first <i>b</i> signs are all +1, the whole input stays fixed and contributes one. This event has probability 2<sup>−<i>b</i></sup>.</p>
        <div class="fc-value"><span>Largest absolute diagonal product</span><strong data-fc="bound"></strong></div>
        <p>Every nonzero permutation diagonal must use each identity entry and exactly one entry from each row and column of <i>H</i>. All <i>b</i> selected block entries have magnitude 2<sup>−<i>k</i></sup>.</p>
      </div>
    </div>
    <div class="fc-enum">
      <h4>Check every block input</h4>
      <p>The identity coordinates stay fixed. Direct dot products on the block give both the average score and the fraction of inputs sent exactly to sign vectors.</p>
      <button type="button" data-fc="run" class="primary"></button>
      <div data-fc="result" role="status" aria-atomic="true"></div>
    </div>
    <p class="fc-conclusion"><strong>Why no fixed exponent works.</strong> The construction extends to every positive integer <i>k</i>. For any proposed fixed <i>D</i>, take <i>k</i> &gt; <i>D</i>. Then every absolute diagonal product is at most <i>n</i><sup>−<i>k</i></sup> &lt; <i>n</i><sup>−<i>D</i></sup>, while the score is at least 1/<i>n</i>.</p>
    <span class="fc-sr" role="status" data-fc="live"></span>
  </div>`;

  // In a tensor entry, each equal pair of base-four digits contributes one minus sign.
  function sign(row, col, k) {
    let result = 1;
    for (let digit = 0; digit < k; digit++) {
      if ((row & 3) === (col & 3)) result = -result;
      row >>= 2;
      col >>= 2;
    }
    return result;
  }

  function fraction(num, den) {
    let a = num, b = den;
    while (b) [a,b] = [b,a%b];
    return String(num/a)+'/'+String(den/a);
  }

  function enumerate(k) {
    if (k !== 1 && k !== 2) throw new RangeError('Enumeration requires k = 1 or 2');
    const b = 4**k, q = 2**k, count = 2**b;
    const rows = Array.from({length:b},(_,i) => Array.from({length:b},(_,j) => sign(i,j,k)));
    const input = new Int8Array(b);
    let total = 0n, hits = 0n;
    for (let index = 0; index < count; index++) {
      for (let j = 0; j < b; j++) input[j] = (index >> j) & 1 ? 1 : -1;
      let product = 1n, hit = true;
      for (const row of rows) {
        // Integer dot products are bounded by 16. Divide by q only after accumulating.
        let dot = 0;
        for (let j = 0; j < b; j++) dot += row[j] * input[j];
        const magnitude = Math.abs(dot);
        if (magnitude !== q) hit = false;
        product *= BigInt(magnitude);
      }
      total += product;
      if (hit) hits++;
    }
    return {blockInputsChecked:count,blockHits:Number(hits),
      score:fraction(total,BigInt(count)*BigInt(q)**BigInt(b)),hitFraction:fraction(hits,BigInt(count))};
  }

  function mount(root) {
    if (root.dataset.fcBound) return;
    const get = name => root.querySelector('[data-fc="'+name+'"]');
    const power = get('power'), shift = get('shift');
    const path = (name,value) => get(name).setAttribute('d',value);
    const set = (name,value) => { get(name).textContent = value; };
    const show = (name,value) => { get(name).innerHTML = value; };
    let k, b;
    function diagonal() {
      const offset = Number(shift.value);
      let outline = '', minus = 0;
      for (let i=0;i<b;i++) {
        const j = (i+offset)%b;
        if (sign(i,j,k)<0) minus++;
        outline += 'M'+(10*j+1)+' '+(10*i+1)+'h8v8h-8Z';
      }
      path('outline',outline);
      path('selected',outline);
      set('offset',offset);
      set('sample', (b-minus)+' positive and '+minus+' negative entries. The absolute product stays the same.');
      get('matrix').setAttribute('aria-label', b+' by '+b+' Hadamard block. Each row contains '+((b+2**k)/2)+' positive and '+((b-2**k)/2)+' negative entries of magnitude 1/'+2**k+'. The outlined column in row i is i plus '+offset+' modulo '+b+', counting from zero.');
      set('live','Tensor power '+k+'. Block size '+b+'. Score at least 2 to the minus '+b+'. Maximum absolute diagonal product 2 to the minus '+k*b+'. Current selection contains '+minus+' negative entries.');
    }
    function draw() {
      k = Number(power.value);
      if (![1,2,3].includes(k)) return;
      b = 4**k;
      get('run').hidden = k === 3;
      get('run').disabled = k === 3;
      set('run',k === 3 ? '' : 'Enumerate all '+(2**b).toLocaleString('en-US')+' inputs');
      set('result',k === 3 ? 'Enumeration is off for k = 3. Checking all 2⁶⁴ inputs is impractical. Select k = 1 or 2 to run a finite check.' : '');
      const side = 10*b;
      get('matrix').setAttribute('viewBox','0 0 '+side+' '+side);
      let cells = '', plus = '', minus = '', grid = '';
      for (let i=0;i<b;i++) {
        const y=10*i;
        if (i) grid+='M0 '+y+'h'+side+'M'+y+' 0v'+side;
        for (let j=0;j<b;j++) {
          const x=10*j;
          if (sign(i,j,k)>0) {
            cells+='M'+x+' '+y+'h10v10h-10Z';
            plus+='M'+(x+3)+' '+(y+5)+'h4m-2 -2v4';
          } else minus+='M'+(x+3)+' '+(y+5)+'h4';
        }
      }
      path('cells',cells); path('plus',plus); path('minus',minus); path('grid',grid);
      set('pos','1/'+2**k); set('neg','−1/'+2**k);
      set('size','H is '+b+' × '+b);
      show('space','The picture shows only the block of size <i>b</i> = 4<sup>'+k+'</sup> = '+b+'. The full matrix <i>O</i> = diag(<i>H</i>, <i>I</i><sub>n−b</sub>) has dimension <i>n</i> = 2<sup>'+b+'</sup> = '+(1n<<BigInt(b)).toLocaleString('en-US')+'.');
      show('score','<i>s</i>(<i>O</i>) ≥ 2<sup>−'+b+'</sup> = 1/<i>n</i>');
      show('bound','(1/'+2**k+')<sup>'+b+'</sup> = 2<sup>−'+(k*b)+'</sup> = <i>n</i><sup>−'+k+'</sup>');
      shift.max = b-1;
      shift.value = 0;
      diagonal();
    }
    get('run').addEventListener('click',() => {
      if (k !== 1 && k !== 2) return;
      const {score,hitFraction,blockHits,blockInputsChecked} = enumerate(k);
      set('result','Exact score = '+score+'. Exact hit fraction = '+hitFraction+' ('+
        blockHits.toLocaleString('en-US')+' hits in '+blockInputsChecked.toLocaleString('en-US')+' inputs). '+
        (score === hitFraction ? 'Every other input contributes zero.' : 'Some inputs outside the sign cube after transformation still contribute a positive product magnitude.'));
    });
    power.addEventListener('change',draw);
    shift.addEventListener('input',diagonal);
    draw();
    root.dataset.fcBound = 'true';
  }
  const bind = () => document.querySelectorAll('.fmr-cube').forEach(mount);
  return {html,bind,enumerate};
})();

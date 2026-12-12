# What does the cube counterexample refute?

[Explore the block](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/#p/mo-172723) · [Compare the reports](https://finish-math-responsibly.blakeastone-dallas.chatgpt.site/triage.html?problem=mo-172723) · [Run the checker](../tools/cube.py)

A small group of coordinates can defeat every permutation diagonal while all other coordinates stay fixed. This note spells out the Hadamard obstruction already described in the [upstream scope review](https://lefttosolve.com/p/mo-172723). It claims no new discovery. The imported disagreement stays visible. The following calculation checks a mathematical construction independently of the submitted Lean file.

## The exact question

For a real orthogonal matrix $O$ of order $n$, let $x$ be uniform on the sign cube $Q_n=\{-1,1\}^n$. Define

$$
s(O)=\mathbb E_x \left|\prod_i(Ox)_i\right|,\qquad
s_0(O)=\Pr[Ox\in Q_n],\qquad
M(O)=\max_{\sigma\in S_n}\left|\prod_i O_{i,\sigma(i)}\right|.
$$

Every exact hit contributes one to the expectation. Other terms are nonnegative, so $s_0(O)\le s(O)$. The upper bound $s(O)\le 1$ follows by applying the arithmetic–geometric mean inequality to the squared output coordinates, whose sum is $n$.

[Scott Aaronson’s 2014 question](https://mathoverflow.net/questions/172723) uses the average and asks about closeness measured by a diagonal product. Make the exponents in the [posted target](https://lefttosolve.com/p/mo-172723) explicit. For each $C>0$, can one choose a $D>0$ that works for every $n\ge 2$ and every such $O$, so that

$$
s(O)\ge n^{-C} \quad\Longrightarrow\quad M(O)\ge n^{-D} \quad ?
$$

## An obstruction for every proposed exponent

Fix $C=1$. Given $D>0$, choose any integer $k>D$. Set $b=4^k$ and $n=2^b$. Let $J_4$ be the all-ones matrix, and set

$$
B=J_4/2-I_4,\qquad H=B^{\otimes k},\qquad O=\operatorname{diag}(H,I_{n-b}).
$$

1. **Orthogonality.** The symmetric matrix $B$ satisfies $B^2=I_4$ since $J_4^2=4J_4$. Its row sums equal one. Both orthogonality and unit row sums pass to the tensor product. Each entry of $H$ has magnitude $2^{-k}$.
2. **Many hits.** When the first $b$ signs are all positive, $Ox=x$. This event has probability $2^{-b}=1/n$, giving $s(O)\ge s_0(O)\ge 1/n$.
3. **Small diagonals.** Every nonzero permutation product has to use every identity row in its own column. The remaining $b$ factors all have magnitude $2^{-k}$. The main diagonal attains that product in absolute value. Thus $M(O)=2^{-kb}=n^{-k}<n^{-D}$.

This refutes the uniform implication in arbitrarily large dimensions. The diagram highlights cyclic shifts, while the argument covers all permutations.

## Why a structural question survives

Only $\log_2 n$ rows differ from the identity. A definition allowing exceptional rows could still classify this matrix as close. [Aaronson and Hoi Nguyen, Question 1.2](https://arxiv.org/pdf/1409.7447v2#page=2) ask for a classification using a probability threshold for contractions. In the same paper Theorem 1.4 uses the exact-hit probability for orthogonal matrices. For each fixed $0<\varepsilon<1$, its conclusion allows $O(n^{1-\varepsilon})$ exceptional rows, comfortably accommodating this block. A lower bound for the expectation alone does not supply the exact-hit hypothesis. The bound $|\operatorname{Per}(O)|\le s(O)$ also runs in the wrong direction to infer a large permanent from this example.

The [upstream submission](https://github.com/lefttosolve2/open-math-agents/pull/30041) lists the account marcusbuffett and discloses Codex use. The [scope objection](https://github.com/lefttosolve2/open-math-agents/blob/8fb26cfdfbdc1a6da1d6f7525c497d7a3a160492/content/open_review.json) and the [community fidelity report](https://github.com/lefttosolve2/open-math-agents/issues/127094) address different concerns. A statement can match the displayed test and still fail to capture the broader research goal. We have neither replayed that Lean file here nor established historical priority. [Attribution register](../dist/credit.json) entries beginning with **mo-172723** preserve the roles and sources.

## Reproduce the finite checks

From the repository root with Python 3.10 or newer, run

    python3 -I tools/cube.py
    python3 -m unittest discover -s tests -p test_cube.py
    node --test tests/cube.test.cjs

The identity tail contributes absolute value one. Enumerating the $2^b$ block inputs therefore computes both quantities exactly for each of the first two cases. Python uses distances between sign masks. The [browser implementation](../dist/cube.js) forms integer dot products directly. Both accumulate whole numbers before reducing the fraction. Neither constructs the full matrix.

| Tensor power | Block size | Inputs checked | Sign hits | Exact-hit fraction | Average score | Maximum absolute diagonal product |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 4 | 16 | 8 | 1/2 | 1/2 | $2^{-4}$ |
| 2 | 16 | 65,536 | 896 | 7/512 | 17479/1048576 | $2^{-32}$ |
| 3 | 64 | 0 | Unknown | $\ge 2^{-64}$ | $\ge 2^{-64}$ | $2^{-192}$ |

For the last case the checker verifies the block, the all-positive witness and the product bound. The JSON uses null for quantities that would require full enumeration. The general conclusion follows from the three-step argument above.

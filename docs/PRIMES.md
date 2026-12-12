# Why there is always another prime

For every natural number $n$, some prime $p$ satisfies $p \ge n$. The order of the quantifiers matters. Choose the bound first, then find a prime. Given any nonempty finite list of primes, take $n$ one greater than its largest member. The theorem supplies a prime outside the list.

## Two ways to find a new prime

**Euclid’s argument.** In [*Elements*, Book IX, Proposition 20](https://www.claymath.org/library/historical/euclid/files/elem.9.20.html), Euclid illustrates the argument with three given primes. Add one to their least common multiple. If the result is prime, it is new. Otherwise a prime divisor exists by [Book VII, Proposition 31](https://www.claymath.org/library/historical/euclid/files/elem.7.31.html). None of the given primes can divide both consecutive integers, since it would then divide one.

**Mathlib’s argument.** Take the least prime factor $p$ of $n!+1$, which is at least two. If $p\le n$, then $p$ divides $n!$ as well, giving the same contradiction. The construction even gives $p>n$. For instance, $5!+1=121=11^2$. The new prime is 11. The construction works even when the number formed by adding one is composite.

## What a Lean replay checks

The published [Mathlib declaration](https://leanprover-community.github.io/mathlib4_docs/Mathlib/Data/Nat/Prime/Infinite.html#Nat.exists_infinite_primes) supplies the proof in this minimal example.

```lean
import Mathlib.Data.Nat.Prime.Infinite

example : ∀ n : ℕ, ∃ p ≥ n, Nat.Prime p :=
  Nat.exists_infinite_primes
```

The [source file at a fixed revision](https://github.com/leanprover-community/mathlib4/blob/f1d23bf8abfec4356d6244d4312d37a6d53bc89a/Mathlib/Data/Nat/Prime/Infinite.lean) credits Leonardo de Moura, Jeremy Avigad and Mario Carneiro. The published mathematics goes back to Euclid. The formal proof belongs to the Mathlib development. The project’s contribution here is a check against a stated target.

A successful check of this example would show that Lean accepts the imported theorem at the required type. It relies on the imported environment. To audit a particular [replay](FORMAL.md), consult its own pinned versions, inputs, output and axiom report. The source link above illustrates the argument. Only the run record identifies the revision actually checked. This guide reports no execution or independent review.

## What still needs a proof

| Catalog question | Extra requirement beyond unbounded primes |
| --- | --- |
| Twin primes · `TwinPrimes.twin_primes` | Find arbitrarily large primes $p$ for which $p+2$ is also prime. |
| Mersenne primes · `Mersenne.infinitely_many_mersenne_primes` | Show that $2^q-1$ is prime for infinitely many exponents $q$. Even a prime exponent can fail, as $2^{11}-1=23\cdot89$. |
| Binary Goldbach · `GoldbachConjecture.goldbach` | For each prescribed even $m\ge4$, find primes $p,q$ with $p+q=m$. Both primes must be smaller than $m$. |

Each of these assertions would imply infinitely many primes. For Goldbach, a largest prime $P$ would make the even number $2P+2$ impossible to represent. Euclid’s theorem alone supplies none of the extra conditions. Replaying it changes no status for these questions.

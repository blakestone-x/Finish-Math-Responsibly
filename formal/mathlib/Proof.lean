theorem primeProof : ∀ n : Nat, ∃ p : Nat, n ≤ p ∧ Nat.Prime p :=
  Nat.exists_infinite_primes

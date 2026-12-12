-- Euler's original assertion specialized to k = 5. The restriction n > 1
-- excludes a single summand equal to the target. There is no claim for k ≥ 6.
def EulerFifthClaim : Prop :=
  ∀ (xs : List Nat) (t : Nat),
    1 < xs.length →
    xs.all (fun x => decide (0 < x)) = true →
    0 < t →
    xs.foldl (fun s x => s + x ^ 5) 0 = t ^ 5 →
    5 ≤ xs.length

def EulerTarget : Prop :=
  (27 ^ 5 + 84 ^ 5 + 110 ^ 5 + 133 ^ 5 = (144 : Nat) ^ 5) ∧
  ¬ EulerFifthClaim

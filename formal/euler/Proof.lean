-- Exact natural-number computation by kernel reduction.
theorem eulerIdentity :
    27 ^ 5 + 84 ^ 5 + 110 ^ 5 + 133 ^ 5 = (144 : Nat) ^ 5 := rfl

theorem eulerRefutation : ¬ EulerFifthClaim := by
  intro claim
  have impossible : 5 ≤ (4 : Nat) :=
    claim [27, 84, 110, 133] 144 (by decide) rfl (by decide) eulerIdentity
  exact (by decide : ¬ 5 ≤ (4 : Nat)) impossible

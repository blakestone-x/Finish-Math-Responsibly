import Mathlib.Data.Nat.Prime.Infinite

def PrimeTarget : Prop := ∀ n : Nat, ∃ p : Nat, n ≤ p ∧ Nat.Prime p

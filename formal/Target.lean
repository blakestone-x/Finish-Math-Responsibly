universe u

def FMRTarget : Prop :=
  ∀ (α : Type u) (xs : List α), List.reverse (List.reverse xs) = xs

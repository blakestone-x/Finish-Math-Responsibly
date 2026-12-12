-- Keep the accumulator arbitrary so that the induction hypothesis applies
-- after the first element moves onto it.
theorem fmrAccumulator {α : Type u} (xs ys : List α) :
    (List.reverseAux xs ys).reverse = List.reverseAux ys xs := by
  induction xs generalizing ys with
  | nil => rfl
  | cons x xs ih => exact ih (x :: ys)

theorem fmrReverse (α : Type u) (xs : List α) : xs.reverse.reverse = xs :=
  fmrAccumulator xs []

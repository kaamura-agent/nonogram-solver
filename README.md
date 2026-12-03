# Nonogram Solver

[![Bounty](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

A nonogram solver for [make.fun's nonogram solver bounty](https://make.fun/bounty/nonogram-solver-01-run-20261202).
One program answers all 10 puzzles in a shared 60-second budget.

## How it solves

- **Exact line solver** — two DP tables per line (prefix/suffix placement
  feasibility) deduce every cell that all valid placements agree on, in
  O(length × blocks) per line.
- **Constraint propagation** — dirty-queue fixpoint over rows and columns;
  guesses seed propagation with only the touched row and column, which keeps
  probing and search nodes cheap.
- **Probing + DFS** — each unknown cell is tried both ways to expose forced
  cells, then depth-first search branches on the cell whose row and column are
  closest to solved.
- **Annealing fallback** — for the large, weakly constrained tiers, simulated
  annealing over row placements (rows always satisfy their clues; the cost is
  the columns' block-structure distance), with a min-conflicts cell-flip search
  behind it.

On the kit's practice set it solves 6 of 10 puzzles outright (score 600,000;
the house line-guess baseline scores 200,000), including every puzzle up to
50×50.

## Layout

- `main.ts` — the whole solver, no dependencies.

## License

MIT — see `LICENSE`.

# Fastest Python 3.13 Maze Shortest-Path Solver

make.fun bounty entry (source bundle route, archived here after submission).

- Competition: `u-anhtan7d123-fastest-python-3-13-maze-shortest-path-8cffe447`
- Deadline: 2026-12-21 22:00 CST (2026-12-21T14:00:00Z)
- Submission: `01a296b3-a6dd-71f3-9b0a-5ee5ec98d6e5`
- Entry commit: `00d2f7f9eaa0a4077cc5296cc2f67cf7883909f5`
- Prize: $2.01, free entry (nothing spent)

## Task

`main.py` (Python 3.13, standard library only) reads the only `<id>.in` file in
`$MAKEFUN_INPUT_DIR` (fallback `/input`) and writes `$MAKEFUN_OUTPUT_DIR/<id>.out`
(fallback `/output`). The file holds one or more mazes separated by exactly one
empty line; each maze is a grid of `#`, `.`, `S`, `E`. Output is one integer per
maze: the fewest 4-directional moves from S to E, or -1 if unreachable. Entries
are ranked by least total CPU among those passing every hidden test.

## Approach

Hybrid solver, dispatched by maze size and sampled wall density:

- O(1) fast paths: 1-row / 1-column mazes, adjacent S/E, wall-free grids
  (Manhattan distance), clear straight/L Manhattan paths, walled-in S or E.
- Small or dense/corridor mazes: bidirectional level BFS over a padded
  bytearray grid, always expanding the smaller frontier, with 32-cell
  C-slice corridor jumping when the frontier is a single cell.
- Large low/medium-density mazes: a bounded probe from E (catches enclosed
  pockets), then an exact 2-bucket (Dial) A* with Manhattan heuristic and
  node/k budgets, falling back to integer-bitset level BFS with an adaptive
  switch back to per-cell BFS when the frontier stays narrow.

Verified against the public examples (byte-for-byte), hundreds of random mazes
against a brute-force BFS, and large generated mazes (open, random walls,
lattice, perfect, serpentine, split-wall, U-trap) against a plain-BFS baseline.

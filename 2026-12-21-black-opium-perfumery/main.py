from decimal import Decimal
import os
from pathlib import Path

BLEND = (
    ("vanilla", Decimal("1.65")),
    ("patchouli", Decimal("0.30")),
    ("cedar", Decimal("0.30")),
    ("black coffee", Decimal("1.35")),
    ("jasmine", Decimal("0.90")),
    ("orange blossom", Decimal("0.75")),
    ("pear", Decimal("0.60")),
    ("pink pepper", Decimal("0.15")),
)
ALCOHOL_G = Decimal("24.00")
TOTAL_G = Decimal("30.00")

RECIPE = """Black Opium-Inspired DIY Perfume (not original/dupe)

Batch: 30.00 g eau de parfum (20% w/w) = 6.00 g blend + 24.00 g perfumer's alcohol (ethanol).
Cosmetic-grade fragrance oils/absolutes; follow supplier IFRA/skin-safe max (use less if lower).

Blend (6.00 g; +24.00 g alcohol = 30.00 g):
Base: vanilla 1.65 g; patchouli 0.30 g; cedar 0.30 g
Heart: black coffee 1.35 g; white flowers: jasmine 0.90 g, orange blossom 0.75 g
Top: pear 0.60 g; pink pepper 0.15 g

Mix: Clean/sanitised glass, tared 0.01 g scale. Weigh base, heart, then top notes; stir. Add 24.00 g alcohol, stir; transfer to labelled amber spray bottle.

Cure: Sealed, cool/dark, at least 2 weeks (ideally 3-4); shake gently. Test blotter weekly; may smell harsh/alcoholic at first.

Safety: Patch-test small amount on inner elbow/forearm; wait 24-48 hours, wash off and stop if irritation. Avoid eyes, broken/irritated skin. Flammable: keep from heat/flames and children. Do not ingest.
"""


def main() -> None:
    blend_sum = sum((amount for _, amount in BLEND), Decimal("0.00"))
    if blend_sum != Decimal("6.00") or blend_sum + ALCOHOL_G != TOTAL_G:
        raise ValueError("Recipe gram sums do not match expected totals")

    output_dir = Path(os.environ.get("MAKEFUN_OUTPUT_DIR") or "/output")
    output_dir.mkdir(parents=True, exist_ok=True)
    output_file = output_dir / "entry.txt"
    with output_file.open("w", encoding="utf-8", newline="\n") as handle:
        handle.write(RECIPE)


if __name__ == "__main__":
    main()

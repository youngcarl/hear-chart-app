"""Fine-tune the team's browser digit checkpoint on synthetic chart glyphs."""
import argparse
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "round4-audit"))
from train_small import DEVELOPMENT_EXTRAS, FONTS, PREVIOUS_EXTRAS, base, fine_tune, make_small_set

import numpy as np


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkpoint", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--seed", type=int, default=4813)
    parser.add_argument("--epochs", type=int, default=14)
    parser.add_argument("--learning-rate", type=float, default=0.025)
    parser.add_argument("--small-per-digit", type=int, default=2600)
    args = parser.parse_args()
    if args.output.resolve() == args.checkpoint.resolve():
        parser.error("Output must be a separate file from the starting checkpoint")
    if args.epochs < 1 or args.learning_rate <= 0 or args.small_per_digit < 1:
        parser.error("Training parameters must be positive")

    rng = np.random.default_rng(args.seed)
    fonts = (*base.TRAIN_FONTS, *PREVIOUS_EXTRAS, *DEVELOPMENT_EXTRAS)
    assert set(fonts).isdisjoint(base.TEST_FONTS)
    broad, broad_labels = base.make_set(
        [FONTS / name for name in fonts], 2500, rng, base.AUGMENT_SIZES, True
    )
    small, small_labels = make_small_set(fonts, args.small_per_digit, rng)
    weights = fine_tune(
        np.concatenate((broad, small)), np.concatenate((broad_labels, small_labels)), rng,
        checkpoint=args.checkpoint, epochs=args.epochs, learning_rate=args.learning_rate,
    )
    test_rng = np.random.default_rng(2602)
    for title, sizes, count in (
        ("Held-out fonts, 10-41px", base.BASE_SIZES, 180),
        ("Held-out fonts, 6-12px", base.SMALL_SIZES, 60),
    ):
        test, labels = base.make_set([FONTS / name for name in base.TEST_FONTS], count, test_rng, sizes)
        base.report(title, test, labels, weights)

    model = {"width": base.WIDTH, "height": base.HEIGHT, "hidden": base.HIDDEN}
    for key, weight in zip(("w1", "b1", "w2", "b2"), weights):
        model[key] = np.round(weight.astype(float).ravel(), 5).tolist()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_bytes((json.dumps(model, separators=(",", ":")) + "\n").encode("utf-8"))
    for name, path in (("Initial checkpoint", args.checkpoint), ("Fine-tuned checkpoint", args.output)):
        print(f"{name}: {hashlib.sha256(path.read_bytes()).hexdigest()}  {path}")
    print(f"Training glyphs: {len(broad) + len(small)}, including {len(small)} resized small glyphs")


if __name__ == "__main__":
    main()

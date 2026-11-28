"""Continue training a browser digit checkpoint on glyphs cropped like screenshot labels."""
import argparse
import hashlib
import json
import os
import sys
from pathlib import Path

os.environ.setdefault("OPENBLAS_NUM_THREADS", "2")
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "round4-audit"))
from train_small import DEVELOPMENT_EXTRAS, FONTS, PREVIOUS_EXTRAS, base, fine_tune

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter


def screenshot_glyph(font, digit, rng):
    """Native text-band bounds, horizontal soft-edge extension and peak-ink scaling."""
    tile = Image.new("L", (48, 48))
    draw = ImageDraw.Draw(tile)
    x, y = (int(n) for n in rng.integers(4, 12, size=2))
    draw.text((x, y), str(digit), font=font, fill=int(rng.integers(170, 256)))
    scale = rng.uniform(0.62, 1.18)
    dims = (round(48 * scale * rng.uniform(0.93, 1.08)), round(48 * scale))
    tile = tile.resize(dims, Image.Resampling.LANCZOS)
    if rng.random() < 0.25:
        tile = tile.filter(ImageFilter.GaussianBlur(rng.uniform(0.15, 0.55)))
    pixels = np.asarray(tile)
    ys, xs = np.nonzero(pixels >= 107)
    if len(ys) == 0:
        return None
    top, bottom = ys.min(), ys.max() + 1
    left, right = xs.min(), xs.max() + 1
    band = pixels[top:bottom]
    if left > 0 and band[:, left - 1].max() >= 70:
        left -= 1
    if right < band.shape[1] and band[:, right].max() >= 70:
        right += 1
    crop = band[:, left:right]
    if crop.shape[0] < 5 or crop.shape[1] == 0:
        return None
    return base.normalize(np.round(crop * (255.0 / crop.max())).astype(np.uint8))


def train(args):
    rng = np.random.default_rng(args.seed)
    fonts = (*base.TRAIN_FONTS, *PREVIOUS_EXTRAS, *DEVELOPMENT_EXTRAS)
    assert set(fonts).isdisjoint(base.TEST_FONTS)
    broad, broad_labels = base.make_set([FONTS / f for f in fonts], 1200, rng, base.AUGMENT_SIZES, True)
    pool = [ImageFont.truetype(str(FONTS / f), size) for f in fonts for size in range(9, 23)]
    features, labels = [], []
    for digit in range(10):
        for _ in range(args.small_per_digit):
            feature = None
            while feature is None:
                feature = screenshot_glyph(pool[int(rng.integers(len(pool)))], digit, rng)
            features.append(feature)
            labels.append(digit)
    weights = fine_tune(np.concatenate((broad, np.asarray(features))), np.concatenate((broad_labels, labels)), rng,
                        checkpoint=args.checkpoint, epochs=args.epochs, learning_rate=args.learning_rate)
    model = {"width": base.WIDTH, "height": base.HEIGHT, "hidden": base.HIDDEN}
    for key, weight in zip(("w1", "b1", "w2", "b2"), weights):
        model[key] = np.round(weight.astype(float).ravel(), 5).tolist()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_bytes((json.dumps(model, separators=(",", ":")) + "\n").encode("utf-8"))
    for file in (args.checkpoint, args.output):
        print(hashlib.sha256(file.read_bytes()).hexdigest(), file)
    print(f"Training glyphs: {len(labels) + len(broad_labels)}, including {len(labels)} screenshot-like crops")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--checkpoint", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--epochs", type=int, default=18)
    parser.add_argument("--learning-rate", type=float, default=0.035)
    parser.add_argument("--small-per-digit", type=int, default=4000)
    parser.add_argument("--seed", type=int, default=44213)
    args = parser.parse_args()
    if args.checkpoint.resolve() == args.output.resolve():
        parser.error("Output must differ from checkpoint")
    if args.epochs < 1 or args.learning_rate <= 0 or args.small_per_digit < 1:
        parser.error("Training parameters must be positive")
    train(args)

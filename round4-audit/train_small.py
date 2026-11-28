"""Round 4 candidate with extra weight on small, resized screenshot glyphs."""

import argparse
import importlib.util
import json
import os
from pathlib import Path

os.environ.setdefault("OPENBLAS_NUM_THREADS", "2")

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

RUN = Path(__file__).resolve().parent
REPO = RUN.parent
spec = importlib.util.spec_from_file_location("base_digit_training", REPO / "scripts/train_chart_digits.py")
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)
FONTS = Path(os.environ["WINDIR"]) / "Fonts"
PREVIOUS_EXTRAS = (
    "corbel.ttf", "Candarab.ttf", "times.ttf", "courbd.ttf", "ARIALN.TTF",
    "bahnschrift.ttf", "ARIALNB.TTF", "segoeuil.ttf", "CENTURY.TTF",
)
DEVELOPMENT_EXTRAS = (
    "georgia.ttf", "FRAMDCN.TTF", "calibrib.ttf", "Deng.ttf", "GOTHICB.TTF",
    "segoeuisl.ttf", "ariali.ttf", "corbelb.ttf",
)


def small_feature(font, digit, rng):
    ink = Image.new("L", (72, 72))
    ImageDraw.Draw(ink).text((20 + rng.integers(4), 14 + rng.integers(4)), str(digit), fill=255, font=font)
    reduced_width = round(72 * rng.uniform(0.56, 1.08))
    reduced_height = round(72 * rng.uniform(0.6, 0.98))
    ink = ink.resize((reduced_width, reduced_height), Image.Resampling.LANCZOS)
    if rng.random() < 0.55:
        ink = ink.filter(ImageFilter.GaussianBlur(radius=rng.uniform(0.12, 0.55)))
    pixels = np.asarray(ink)
    # Approximate the hard/soft bounds and contrast normalization at inference.
    ys, xs = np.nonzero(pixels >= rng.integers(65, 131))
    if len(xs) == 0:
        return None
    crop = pixels[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    visible = max(1, int(crop.max()))
    return base.normalize(np.round(crop * (255.0 / visible)).astype(np.uint8))


def make_small_set(fonts, n, rng):
    pool = [ImageFont.truetype(str(FONTS / font), size) for font in fonts for size in range(10, 20)]
    features, labels = [], []
    for digit in range(10):
        for _ in range(n):
            feature = None
            while feature is None:
                feature = small_feature(pool[rng.integers(len(pool))], digit, rng)
            features.append(feature)
            labels.append(digit)
    return np.array(features), np.array(labels)


def fine_tune(inputs, labels, rng, *, checkpoint=REPO / "src/data/chart-digit-model.json",
              epochs=10, learning_rate=0.02):
    model = json.loads(checkpoint.read_text(encoding="utf-8"))
    shapes = ((model["width"] * model["height"], model["hidden"]), (model["hidden"],),
              (model["hidden"], 10), (10,))
    original = [np.array(model[key], dtype=np.float32).reshape(shape)
                for key, shape in zip(("w1", "b1", "w2", "b2"), shapes)]
    weights = [value.copy() for value in original]
    batch_size = 96
    for epoch in range(epochs):
        step = learning_rate / (1 + 0.12 * epoch)
        order = rng.permutation(len(labels))
        for start in range(0, len(labels), batch_size):
            idx = order[start:start + batch_size]
            batch = inputs[idx]
            hidden, error = base.forward(batch, weights)
            error[np.arange(len(idx)), labels[idx]] -= 1
            error /= len(idx)
            hidden_error = (error @ weights[2].T) * (hidden > 0)
            gradients = (batch.T @ hidden_error, hidden_error.sum(axis=0), hidden.T @ error, error.sum(axis=0))
            for weight, anchor, gradient in zip(weights, original, gradients):
                weight -= step * (gradient + 0.01 * (weight - anchor))
    return weights


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--warm", action="store_true")
    args = parser.parse_args()
    rng = np.random.default_rng(2601)
    fonts = (*base.TRAIN_FONTS, *PREVIOUS_EXTRAS, *DEVELOPMENT_EXTRAS)
    assert set(fonts).isdisjoint(base.TEST_FONTS)
    wide, wide_labels = base.make_set([FONTS / f for f in fonts], 2500, rng, base.AUGMENT_SIZES, True)
    small, small_labels = make_small_set(fonts, 1800, rng)
    features = np.concatenate((wide, small))
    labels = np.concatenate((wide_labels, small_labels))
    weights = fine_tune(features, labels, rng) if args.warm else base.train(features, labels, rng)
    test_rng = np.random.default_rng(2602)
    regular_test, regular_labels = base.make_set([FONTS / f for f in base.TEST_FONTS], 180, test_rng, base.BASE_SIZES)
    small_test, small_test_labels = base.make_set([FONTS / f for f in base.TEST_FONTS], 60, test_rng, base.SMALL_SIZES)
    base.report("Held-out fonts (10–41px)", regular_test, regular_labels, weights)
    base.report("Held-out fonts (6–12px)", small_test, small_test_labels, weights)
    model = {"width": base.WIDTH, "height": base.HEIGHT, "hidden": base.HIDDEN}
    for name, weight in zip(("w1", "b1", "w2", "b2"), weights):
        model[name] = np.round(weight.astype(float).ravel(), 5).tolist()
    output = RUN / ("candidate-warm.json" if args.warm else "candidate-small.json")
    output.write_text(json.dumps(model, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"Training glyphs: {len(labels):,}, including {len(small_labels):,} resized small glyphs.")
    print(f"{output.name}: {output.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()

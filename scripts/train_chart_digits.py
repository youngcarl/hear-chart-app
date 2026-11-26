"""Train the browser's digit classifier from synthetically rendered glyphs."""

import argparse
import json
import os
from pathlib import Path

os.environ.setdefault("OPENBLAS_NUM_THREADS", "2")

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
WIDTH, HEIGHT, HIDDEN = 16, 20, 40
TRAIN_FONTS = ("arial.ttf", "calibri.ttf", "segoeui.ttf", "tahoma.ttf", "consola.ttf", "verdanab.ttf")
TEST_FONTS = ("trebuc.ttf", "cambriab.ttf")
BASE_SIZES = range(10, 42)
AUGMENT_SIZES = range(6, 43)
SMALL_SIZES = range(6, 13)


def glyph_feature(font, digit, rng, augment=False):
    ink = Image.new("L", (96, 96))
    ImageDraw.Draw(ink).text((12, 12), str(digit), fill=255, font=font)
    if rng.random() < 0.3:
        scale = rng.uniform(0.8, 1.2)
        ink = ink.resize((round(96 * scale), 96), Image.Resampling.BILINEAR)
    pixels = np.asarray(ink)
    if augment:
        # Small screenshot labels arrive blurred, resampled and low-contrast.
        if rng.random() < 0.5:
            pixels = np.asarray(Image.fromarray(pixels).filter(ImageFilter.GaussianBlur(rng.uniform(0.2, 0.9))))
        pixels = (255 * (pixels / 255) ** rng.uniform(0.8, 1.25)).astype(np.uint8)
        low = int(rng.integers(55, 150))
    else:
        low = int(rng.integers(65, 150))
    ys, xs = np.nonzero(pixels >= low)
    if ys.size == 0:
        return None
    return normalize(pixels[ys.min():ys.max() + 1, xs.min():xs.max() + 1])


def normalize(pixels):
    height, width = pixels.shape
    scale = min((WIDTH - 2) / width, (HEIGHT - 2) / height)
    w = max(1, int(width * scale + 0.5))
    h = max(1, int(height * scale + 0.5))
    xs = np.minimum(width - 1, np.floor((np.arange(w) + 0.5) * width / w).astype(int))
    ys = np.minimum(height - 1, np.floor((np.arange(h) + 0.5) * height / h).astype(int))
    features = np.zeros((HEIGHT, WIDTH), dtype=np.float32)
    top, left = (HEIGHT - h) // 2, (WIDTH - w) // 2
    features[top:top + h, left:left + w] = pixels[np.ix_(ys, xs)] / 255
    return features.ravel()


def make_set(font_paths, samples_per_digit, rng, sizes, augment=False):
    fonts = [ImageFont.truetype(str(path), size) for path in font_paths for size in sizes]
    features, labels = [], []
    for digit in range(10):
        for _ in range(samples_per_digit):
            feature = None
            while feature is None:
                feature = glyph_feature(fonts[rng.integers(len(fonts))], digit, rng, augment)
            features.append(feature)
            labels.append(digit)
    return np.array(features), np.array(labels)


def forward(inputs, weights):
    w1, b1, w2, b2 = weights
    hidden = np.maximum(inputs @ w1 + b1, 0)
    logits = hidden @ w2 + b2
    scores = np.exp(logits - logits.max(axis=1, keepdims=True))
    return hidden, scores / scores.sum(axis=1, keepdims=True)


def train(inputs, labels, rng):
    weights = [
        rng.normal(0, np.sqrt(2 / inputs.shape[1]), (inputs.shape[1], HIDDEN)).astype(np.float32),
        np.zeros(HIDDEN, dtype=np.float32),
        rng.normal(0, np.sqrt(2 / HIDDEN), (HIDDEN, 10)).astype(np.float32),
        np.zeros(10, dtype=np.float32),
    ]
    batch_size = 96
    for epoch in range(36):
        learning_rate = 0.14 / (1 + 0.08 * epoch)
        order = rng.permutation(len(labels))
        for start in range(0, len(labels), batch_size):
            idx = order[start:start + batch_size]
            batch = inputs[idx]
            hidden, error = forward(batch, weights)
            error[np.arange(len(idx)), labels[idx]] -= 1
            error /= len(idx)
            hidden_error = (error @ weights[2].T) * (hidden > 0)
            gradients = (batch.T @ hidden_error, hidden_error.sum(axis=0), hidden.T @ error, error.sum(axis=0))
            for weight, gradient in zip(weights, gradients):
                weight -= learning_rate * gradient
    return weights


def report(name, inputs, labels, weights):
    _, scores = forward(inputs, weights)
    correct = scores.argmax(axis=1) == labels
    accepted = scores.max(axis=1) >= 0.8
    print(f"{name}: {len(labels)} glyphs. Accuracy: {correct.mean():.2%}. "
          f"Accuracy at score >= 0.8: {correct[accepted].mean():.2%} "
          f"({accepted.sum()}/{len(accepted)} accepted).")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--font-dir", type=Path, default=Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts")
    parser.add_argument("--seed", type=int, default=2601)
    parser.add_argument("--samples-per-digit", type=int, default=1100)
    parser.add_argument("--augment", action="store_true",
                        help="render 6-42px glyphs with blur, low contrast and stronger threshold noise")
    parser.add_argument("--extra-fonts", default="",
                        help="comma-separated font files appended to the training fonts")
    parser.add_argument("--output", type=Path, default=ROOT / "src/data/chart-digit-model.json")
    args = parser.parse_args()

    rng = np.random.default_rng(args.seed)
    sizes = AUGMENT_SIZES if args.augment else BASE_SIZES
    train_fonts = list(TRAIN_FONTS) + [name.strip() for name in args.extra_fonts.split(",") if name.strip()]
    inputs, labels = make_set([args.font_dir / name for name in train_fonts],
                              args.samples_per_digit, rng, sizes, args.augment)
    test, test_labels = make_set([args.font_dir / name for name in TEST_FONTS], 180, rng, BASE_SIZES)
    weights = train(inputs, labels, rng)
    small, small_labels = make_set([args.font_dir / name for name in TEST_FONTS], 60,
                                   np.random.default_rng(args.seed + 1), SMALL_SIZES)
    report("Held-out fonts, 10-41px", test, test_labels, weights)
    report("Held-out fonts, 6-12px", small, small_labels, weights)
    model = {"width": WIDTH, "height": HEIGHT, "hidden": HIDDEN}
    for name, weight in zip(("w1", "b1", "w2", "b2"), weights):
        model[name] = np.round(weight.astype(float).ravel(), 5).tolist()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(model, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"Training glyphs: {len(labels)}. Held-out font glyphs: {len(test_labels)}.")
    print(f"Browser model: {args.output.stat().st_size:,} bytes -> {args.output}")


if __name__ == "__main__":
    main()
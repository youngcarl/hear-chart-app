"""Derive JPEG, rescaled and blurred variants from the base chart images.

Reads test-data/variant-jobs.json (written by scripts/write-chart-manifest.mjs)
and writes the derived files next to the base images. Deterministic: Pillow
BICUBIC resampling, fixed JPEG quality and 4:2:0 subsampling.
"""

import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
PLAN = ROOT / "test-data" / "variant-jobs.json"


def load(path: Path) -> Image.Image:
    image = Image.open(path)
    if image.mode != "RGB":
        background = Image.new("RGB", image.size, (255, 255, 255))
        background.paste(image, mask=image.split()[-1] if image.mode in ("RGBA", "LA") else None)
        return background
    return image


def main() -> None:
    plan = json.loads(PLAN.read_text(encoding="utf-8"))
    for job in plan["jobs"]:
        source = ROOT / job["src"]
        target = ROOT / job["out"]
        target.parent.mkdir(parents=True, exist_ok=True)
        image = load(source)
        if job["kind"] == "jpeg":
            image.save(target, "JPEG", quality=job["quality"], subsampling=2)
        elif job["kind"] in ("scale", "blur"):
            size = (max(1, round(image.width * job["factor"])), max(1, round(image.height * job["factor"])))
            resized = image.resize(size, Image.Resampling.BICUBIC)
            if job["kind"] == "blur":
                resized.save(target, "JPEG", quality=job["quality"], subsampling=2)
            else:
                resized.save(target, "PNG")
        else:
            raise ValueError(f"unknown variant kind: {job['kind']}")
        print(f"wrote {target.relative_to(ROOT)} ({target.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
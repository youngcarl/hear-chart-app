"""Render the frozen Matplotlib cases. Run after the separate Office exporter."""
import json
from pathlib import Path

from matplotlib.backends.backend_agg import FigureCanvasAgg
from matplotlib.figure import Figure
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "test-data/acceptance-nov28"


def main():
    charts = [case for name in ("manifest.json", "confirmation.json")
              for case in json.loads((DATA / name).read_text(encoding="utf-8"))["charts"]]
    for case in charts:
        if case["source"] != "Matplotlib Agg":
            continue
        width, height = case["pixels"]
        fig = Figure(figsize=(width / 100, height / 100), dpi=100)
        canvas = FigureCanvasAgg(fig)
        ax = fig.subplots()
        fig.subplots_adjust(left=.105, right=.965, top=.82, bottom=.17)
        values = case["values"]
        bars = ax.bar(range(len(values)), values, width=.58, color=case["color"])
        if case["layout"] == "grouped":
            for bar in bars:
                bar.set_width(.26)
            ax.bar([x + .27 for x in range(len(values))],
                   [v * .6 for v in values], width=.26, color="#d67b32")
        if case["layout"] != "no-labels":
            ax.bar_label(bars, labels=[f"{v:g}" for v in values], padding=3,
                         fontfamily=case["font"], fontsize=case["pt"])
        ax.set_title(case["title"], pad=16)
        ax.set_xticks(range(len(values)), case["axis"], fontfamily=case["font"],
                      fontsize=case["pt"])
        ax.set_axisbelow(True)
        ax.grid(axis="y", color="#d8d8d8", lw=.7)
        ax.spines[["top", "right"]].set_visible(False)
        lower, upper = min(0, min(values) * 1.3), max(values) * 1.25
        ax.set_ylim(lower, upper)
        canvas.draw()
        image = Image.frombuffer("RGBA", canvas.get_width_height(), canvas.buffer_rgba(), "raw", "RGBA", 0, 1)
        path = ROOT / case["file"]
        image.convert("RGB").save(path, **({"quality": 73} if path.suffix == ".jpg" else {}))


if __name__ == "__main__":
    main()

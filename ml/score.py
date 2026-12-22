"""Score a complete blind prediction file. No imports from the detector."""
import csv
import json
import sys
from pathlib import Path
from statistics import median


def distance(a, b):
    dp = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        row = [i]
        for j, y in enumerate(b, 1):
            row.append(min(row[-1] + 1, dp[j] + 1, dp[j - 1] + (x != y)))
        dp = row
    return dp[-1]


def pairs(predictions, truth):
    with Path(predictions).open(encoding="utf8") as f:
        data = [json.loads(line) for line in f]
    indexed = {r["filename"]: r for r in data}
    with Path(truth).open(encoding="utf-8-sig", newline="") as f:
        labels = list(csv.DictReader(f))
    if not data or len(indexed) != len(data) or len(indexed) != len(labels) or set(indexed) != {r["filename"] for r in labels}:
        raise ValueError("Missing, duplicate or unmatched records")
    rows = []
    for g in labels:
        r = indexed[g["filename"]]
        if type(r["detected"]) is not bool or g["has_watermark"] not in ("true", "false"):
            raise ValueError("Invalid classification")
        positive = g["has_watermark"] == "true"
        text = g["watermark_text"].replace("\\n", "\n") if positive else ""
        if positive and not text:
            raise ValueError("Missing reference text")
        rows.append(dict(g, positive=positive, detected=r["detected"], predicted=r["text"],
                         reference=text, edits=distance(text, r["text"]), ms=r["ms"]))
    return rows


def stats(rows):
    pos = [r for r in rows if r["positive"]]
    neg = [r for r in rows if not r["positive"]]
    tp = sum(r["detected"] for r in pos)
    fp = sum(r["detected"] for r in neg)
    em = sum(r["detected"] and not r["edits"] for r in pos)

    def ratio(a, b):
        return round(a / b, 5) if b else None

    return dict(positive=len(pos), negative=len(neg), tp=tp, fp=fp, exact=em,
                recall=ratio(tp, len(pos)), precision=ratio(tp, tp + fp),
                f1=ratio(2 * tp, len(pos) + tp + fp), fpr=ratio(fp, len(neg)),
                em=ratio(em, len(pos)), cer=ratio(sum(r["edits"] for r in pos),
                sum(len(r["reference"]) for r in pos)), median_ms=median(r["ms"] for r in rows))


def report(rows):
    result = {"overall": stats(rows)}
    for key in ("subset", "scene_category", "scene_name", "compression_or_transform",
                "watermark_type", "angle_deg", "layout", "font_size_px", "resolution"):
        groups = sorted(set(r[key] for r in rows if r.get(key)))
        if groups:
            result[key] = {k: stats([r for r in rows if r.get(key) == k]) for k in groups}
    result["errors"] = [dict(filename=r["filename"], scene=r.get("scene_name"),
                             transform=r.get("compression_or_transform"),
                             kind=("FN" if r["positive"] else "FP") if r["positive"] != r["detected"] else "OCR",
                             truth=r["reference"], predicted=r["predicted"])
                        for r in rows if r["positive"] != r["detected"] or (r["positive"] and r["edits"])]
    return result


if __name__ == "__main__":
    print(json.dumps(report(pairs(*sys.argv[1:])), ensure_ascii=False, indent=2))

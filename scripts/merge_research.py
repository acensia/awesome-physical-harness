#!/usr/bin/env python3
"""Merge the per-lane research files into docs/data/entries.json.

Inputs, per lane, in research_notes/<title>/:
  <lane>.entries.json   entries tagged on the first-draft axes
  <lane>.retag.json     final-axis tags, keyed by entry name (optional)

Where a lane has no re-tag for an entry, the final axes are derived from the
draft tags as far as they can be and the entry gets tag_confidence "low".

One-off bootstrap step: after the first merge, docs/data/entries.json is the
source of truth and is edited directly. It refuses to overwrite hand-edited
entries unless --force is given.

    python3 scripts/merge_research.py [--force]
"""
import collections
import glob
import json
import os
import re
import sys
import unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "research_notes", "*", "*.entries.json")
DATA = os.path.join(ROOT, "docs", "data")
OUT = os.path.join(DATA, "entries.json")

MULTI = ["paradigm", "level", "grounding", "improvement_target", "subsystems", "model_access", "embodiment", "eval"]
SINGLE = ["form", "hierarchy", "coupling", "clock", "improvement_depth", "kind"]
PLAIN_LISTS = ["org", "models", "benchmarks"]
UNION_ON_DUPLICATE = ["paradigm", "embodiment", "eval", "benchmarks", "model_access"]
FIELD_ORDER = [
    "id", "name", "title", "authors", "org", "date", "venue", "kind", "arxiv", "links",
    "summary", "harness", "paradigm", "form", "level", "hierarchy", "coupling", "clock", "grounding",
    "improvement_depth", "improvement_target", "subsystems", "model_access", "models", "embodiment",
    "eval", "benchmarks", "results", "limitations", "relevance", "verified", "tag_confidence",
    "tag_conflicts", "source_url", "notes", "lanes",
]
# Lanes that catalogue systems outrank the benchmark lane when both describe the same work.
LANE_RANK = {"benchmarks_surveys_taxonomy": 0}

# Draft-axis values -> final-axis values, used only when a lane gave no re-tag.
LOOP_TO_COUPLING = {"one-shot": "open-loop", "replan": "checkpoint", "turn-based": "step",
                    "async-dual": "async", "realtime": "step", "offline": "offline"}
IMPROVEMENT_TO_TARGET = {"memory": "context-memory", "skill-library": "skill-library", "harness-edit": "harness",
                         "weights": "agent-weights", "policy-training": "policy-weights"}
INTERFACE_TO_LEVEL = {"skill-call": "skill", "language": "skill", "spatial": "spatial-target",
                      "low-level": "cartesian", "training-artifact": "artifact"}
# The same work filed under two names by different lanes: fold the first into the second.
SAME_WORK = {
    "Gemini Robotics-ER 2 API": "Gemini Robotics ER 2",
    "Claude plays robotics (Embody)": "Claude plays robotics",
}
# Different works that share a name: give each a qualifier, keyed by arXiv id.
RENAME = {
    "2610.14018": "RoboHarness (coding harness)",
    "2603.24060": "RoboHarness (VLA policy harness)",
}
ALIASES = {
    "kind": {"other:curated-list": "list", "other:tutorial": "survey", "other:protocol-proposal": "standard",
             "other:standards working group": "standard", "tutorial": "survey", "protocol": "standard"},
    "subsystems": {"other:context-economy": "context", "other:force-tactile feedback": "perception-tools"},
}


def slugify(text):
    text = str(text or "").replace("²", "2").replace("$^2$", "2").replace("π", "pi").replace("*", "star")
    text = unicodedata.normalize("NFKD", text)
    text = "".join(c for c in text if not unicodedata.combining(c)).lower()
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-") or "entry"


def as_list(value):
    if value is None or value == "":
        return []
    if isinstance(value, list):
        return [v for v in value if v not in (None, "")]
    return [value]


def first(value):
    if isinstance(value, list):
        return value[0] if value else None
    return value or None


def clean_arxiv(value):
    m = re.search(r"(\d{4}\.\d{4,5})", str(value or ""))
    return m.group(1) if m else None


def norm_title(text):
    return re.sub(r"[^a-z0-9]+", "", str(text or "").lower())


def load_vocab():
    with open(os.path.join(DATA, "taxonomy.json"), encoding="utf-8") as fh:
        tax = json.load(fh)
    return {ax["id"]: [v["id"] for v in ax["values"]] for ax in tax["axes"]}


def load():
    rows, stats = [], {}
    for path in sorted(glob.glob(SRC)):
        lane = os.path.basename(path).replace(".entries.json", "")
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
        retag_path = path.replace(".entries.json", ".retag.json")
        retag = {}
        if os.path.exists(retag_path):
            with open(retag_path, encoding="utf-8") as fh:
                retag = json.load(fh)
        hits = 0
        for item in data:
            if not (isinstance(item, dict) and (item.get("name") or item.get("title"))):
                continue
            item = dict(item)
            item["_lane"] = lane
            tags = retag.get(item.get("name"))
            if isinstance(tags, dict):
                item["_retag"] = tags
                hits += 1
            rows.append(item)
        stats[lane] = (len(data), hits, len(retag))
        print(f"{lane}: {len(data)} entries, {hits} re-tagged" + ("" if hits == len(data) else "  <-- incomplete re-tag"))
    return rows, stats


def derive(item):
    """Final-axis tags from the draft tags, for entries without a re-tag."""
    interface = as_list(item.get("action_interface"))
    loop = first(item.get("loop"))
    improvement = as_list(item.get("improvement"))
    non_system = str(first(item.get("kind")) or "").replace("other:", "") in (
        "survey", "benchmark", "position", "list", "curated-list", "tutorial", "dataset")
    if "code" in interface:
        form = "program"
    elif any(v in interface for v in ("tool-call", "skill-call", "language", "spatial")):
        form = "per-action"
    else:
        form = "n/a" if non_system else "unknown"
    targets = [IMPROVEMENT_TO_TARGET[v] for v in improvement if v in IMPROVEMENT_TO_TARGET]
    if "meta" in improvement:
        depth = "meta"
    elif targets:
        depth = "persistent"
    elif "in-context" in improvement:
        depth = "within-episode"
    elif "none" in improvement:
        depth = "none"
    else:
        depth = "n/a" if non_system else "unknown"
    return {
        "form": form,
        "level": [INTERFACE_TO_LEVEL[v] for v in interface if v in INTERFACE_TO_LEVEL],
        "hierarchy": "agent-over-policy" if "VLA-harness" in as_list(item.get("paradigm")) and not non_system
                     else ("n/a" if non_system else "unknown"),
        "coupling": LOOP_TO_COUPLING.get(loop, "n/a" if non_system or str(loop).startswith("other:n/a") else "unknown"),
        "clock": "n/a" if non_system else "unknown",
        "grounding": [],
        "improvement_target": targets,
        "improvement_depth": depth,
        "tag_confidence": "low",
    }


def normalise(item, vocab, problems):
    out = {k: item.get(k) for k in ("name", "title", "authors", "venue", "summary", "harness", "results",
                                    "limitations", "source_url", "notes")}
    tags = dict(derive(item))
    tags["subsystems"] = as_list(item.get("subsystems"))
    tags["kind"] = first(item.get("kind"))
    tags["paradigm"] = as_list(item.get("paradigm"))
    tags.update({k: v for k, v in (item.get("_retag") or {}).items() if v is not None})
    out["_retagged"] = "_retag" in item

    for axis in MULTI:
        raw = as_list(tags.get(axis) if axis in tags else item.get(axis))
        clean = []
        for v in raw:
            v = ALIASES.get(axis, {}).get(v, v)
            if axis == "paradigm" and v not in vocab[axis]:
                v = "Infra" if str(v).startswith("other:") else v
            if axis == "embodiment" and v not in vocab[axis]:
                v = "other"
            if v in ("n/a", "unknown") and axis != "model_access":
                continue
            if v in vocab[axis]:
                if v not in clean:
                    clean.append(v)
            else:
                problems[(axis, str(v))] += 1
        out[axis] = clean
    for axis in SINGLE:
        v = first(tags.get(axis) if axis in tags else item.get(axis))
        v = ALIASES.get(axis, {}).get(v, v)
        if v not in vocab[axis]:
            if v is not None:
                problems[(axis, str(v))] += 1
            v = "method" if axis == "kind" else "unknown"
        out[axis] = v
    conf = tags.get("tag_confidence")
    out["tag_confidence"] = conf if conf in ("high", "medium", "low") else "medium"

    for key in PLAIN_LISTS:
        out[key] = as_list(item.get(key))
    out["arxiv"] = clean_arxiv(item.get("arxiv"))
    links = item.get("links") if isinstance(item.get("links"), dict) else {}
    out["links"] = {k: v for k, v in links.items() if isinstance(v, str) and v.startswith("http")}
    if out["arxiv"] and "paper" not in out["links"]:
        out["links"]["paper"] = f"https://arxiv.org/abs/{out['arxiv']}"
    out["name"] = (item.get("name") or item.get("title") or "").strip()
    out["title"] = (item.get("title") or out["name"]).strip()
    m = re.match(r"(\d{4})(?:-(\d{1,2}))?", str(item.get("date") or ""))
    out["date"] = (f"{m.group(1)}-{int(m.group(2)):02d}" if m.group(2) else m.group(1)) if m else None
    try:
        out["relevance"] = min(3, max(1, int(item.get("relevance") or 2)))
    except (TypeError, ValueError):
        out["relevance"] = 2
    out["verified"] = bool(item.get("verified"))
    out["_lane"] = item["_lane"]
    return out


def score(item):
    filled = sum(1 for k in ("summary", "harness", "results", "limitations") if item.get(k))
    return (LANE_RANK.get(item["_lane"], 1), item["verified"], item["_retagged"], item["relevance"], filled)


def merge(rows, vocab):
    problems = collections.Counter()
    groups, order, alias = {}, [], {}
    for raw in rows:
        item = normalise(raw, vocab, problems)
        keys = []
        if item["arxiv"]:
            keys.append("arxiv:" + item["arxiv"])
        keys.append("title:" + norm_title(item["title"]))
        keys.append("work:" + norm_title(SAME_WORK.get(item["name"], item["name"])) + ":" + (item["arxiv"] or "none"))
        found = next((alias[k] for k in keys if k in alias), None)
        if found is None:
            found = keys[0]
            groups[found] = []
            order.append(found)
        for k in keys:
            alias.setdefault(k, found)
        groups[found].append(item)

    merged = []
    for key in order:
        items = sorted(groups[key], key=score, reverse=True)
        best = dict(items[0])
        lanes = []
        for other in items:
            if other["_lane"] not in lanes:
                lanes.append(other["_lane"])
            for field in UNION_ON_DUPLICATE:
                for value in other[field]:
                    if value not in best[field]:
                        best[field].append(value)
            for k, v in other["links"].items():
                best["links"].setdefault(k, v)
            for field in ("harness", "results", "limitations", "authors", "venue", "source_url", "arxiv", "date"):
                if not best.get(field) and other.get(field):
                    best[field] = other[field]
            if not best["org"] and other["org"]:
                best["org"] = other["org"]
            best["relevance"] = max(best["relevance"], other["relevance"])
            best["verified"] = best["verified"] or other["verified"]
        # Two lanes read the same work independently. Where one left a single-valued axis open,
        # take the other's reading; where both committed and differ, keep the first and say so.
        conflicts = []
        for field in SINGLE:
            if field == "kind":
                continue
            real = [(o["_lane"], o[field]) for o in items if o.get(field) not in (None, "n/a", "unknown")]
            if not real:
                continue
            if best.get(field) in (None, "n/a", "unknown"):
                best[field] = real[0][1]
            others = sorted({v for _, v in real if v != best[field]})
            if others:
                conflicts.append({"axis": field, "kept": best[field], "also": others})
        if conflicts:
            best["tag_conflicts"] = conflicts
        if "n/a" in best["model_access"] and len(best["model_access"]) > 1:
            best["model_access"].remove("n/a")
        best["lanes"] = lanes
        best["name"] = RENAME.get(best.get("arxiv"), SAME_WORK.get(best["name"], best["name"]))
        merged.append(best)

    seen = set()
    for item in merged:
        base = slugify(item["name"])
        slug, n = base, 2
        while slug in seen:
            slug = f"{base}-{n}"
            n += 1
        seen.add(slug)
        item["id"] = slug
    merged.sort(key=lambda e: (e.get("date") or "", e["name"].lower()), reverse=True)
    return [{k: item.get(k) for k in FIELD_ORDER if k in item} for item in merged], problems


def main():
    vocab = load_vocab()
    rows, _ = load()
    if not rows:
        sys.exit("no research entry files found")
    merged, problems = merge(rows, vocab)
    for (axis, value), n in sorted(problems.items()):
        print(f"dropped unknown {axis} value {value!r} x{n}")
    if os.path.exists(OUT) and "--force" not in sys.argv:
        with open(OUT, encoding="utf-8") as fh:
            current = json.load(fh)
        if any("lanes" not in e and not str(e.get("id", "")).startswith("sample-") for e in current):
            sys.exit(f"{OUT} has hand-edited entries; pass --force to overwrite")
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(merged, fh, ensure_ascii=False, indent=2)
        fh.write("\n")
    shared = [e for e in merged if len(e.get("lanes", [])) > 1]
    split = [e for e in shared if e.get("tag_conflicts")]
    print(f"{len(shared)} works were read by two or more lanes; {len(split)} of them got different values on some axis")
    dup = len(rows) - len(merged)
    print(f"wrote {len(merged)} entries from {len(rows)} rows ({dup} duplicates folded) -> {os.path.relpath(OUT, ROOT)}")


if __name__ == "__main__":
    main()

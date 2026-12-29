#!/usr/bin/env python3
"""Generate README.md (the awesome list) from docs/data.

    python3 scripts/build_readme.py
"""
import collections
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "docs", "data")
SITE = "https://acensia.github.io/awesome-physical-harness/"
LINK_NAMES = {"paper": "paper", "project": "project", "code": "code", "blog": "blog", "docs": "docs", "video": "video"}


def esc(text):
    return str(text or "").replace("|", "\\|").replace("\n", " ").strip()


def as_list(value):
    if value in (None, ""):
        return []
    return value if isinstance(value, list) else [value]


def main():
    with open(os.path.join(DATA, "taxonomy.json"), encoding="utf-8") as fh:
        tax = json.load(fh)
    with open(os.path.join(DATA, "entries.json"), encoding="utf-8") as fh:
        entries = json.load(fh)

    axes = {ax["id"]: ax for ax in tax["axes"]}
    label = {ax["id"]: {v["id"]: v.get("label", v["id"]) for v in ax["values"]} for ax in tax["axes"]}
    keywords = axes["paradigm"]["values"]
    counts = collections.Counter(k for e in entries for k in as_list(e.get("paradigm")))

    out = []
    w = out.append
    w(f"# {tax['title']}")
    w("")
    w(f"{tax['subtitle']}. {len(entries)} entries, last updated {tax['updated']}.")
    w("")
    w(f"**[Open the interactive survey]({SITE})** to filter by any axis, cross-tabulate two axes, walk the timeline, and keep review marks.")
    w("")
    for para in tax.get("intro", []):
        w(para)
        w("")
    report = os.path.join(ROOT, "reports", "Agentic harnesses for robot control.md")
    if os.path.exists(report):
        w("The written survey, with the state of each line of work, the evidence and the case for the axes, is in "
          "[reports/Agentic harnesses for robot control.md](reports/Agentic%20harnesses%20for%20robot%20control.md).")
        w("")

    w("## Keywords")
    w("")
    w("| Keyword | Meaning | Entries |")
    w("|---|---|---|")
    for k in keywords:
        w(f"| **{k['label']}** | {esc(k.get('long'))}. {esc(k.get('desc'))} | {counts.get(k['id'], 0)} |")
    w("")

    w("## Axes")
    w("")
    w("Every entry is tagged on the same axes. The keywords above are one of them; the rest say how a system is built.")
    w("")
    w("| Axis | Question | Values |")
    w("|---|---|---|")
    for ax in tax["axes"]:
        if ax["id"] == "paradigm":
            continue
        values = ", ".join(v.get("label", v["id"]) for v in ax["values"])
        w(f"| **{ax['label']}** | {esc(ax.get('question'))} | {esc(values)} |")
    w("")

    w("## Entries")
    w("")
    w("Each work is listed once, under its first keyword; other keywords and tags follow the summary. "
      "Entries marked *(unchecked)* have not yet been compared against a primary source.")
    w("")
    groups = collections.defaultdict(list)
    for e in entries:
        first = (as_list(e.get("paradigm")) or ["Other"])[0]
        groups[first].append(e)
    order = [k["id"] for k in keywords] + sorted(g for g in groups if g not in {k["id"] for k in keywords})
    for key in order:
        items = groups.get(key)
        if not items:
            continue
        meta = axes["paradigm"]["values"]
        long = next((k.get("long") for k in meta if k["id"] == key), None)
        w(f"### {key}" + (f": {long}" if long else "") + f" ({len(items)})")
        w("")
        items.sort(key=lambda e: (e.get("date") or "", e.get("name", "").lower()), reverse=True)
        for e in items:
            links = e.get("links") or {}
            main_url = links.get("paper") or links.get("project") or links.get("code") or next(iter(links.values()), None)
            name = f"[{esc(e['name'])}]({main_url})" if main_url else esc(e["name"])
            when = " · ".join(x for x in [e.get("date"), e.get("venue") if e.get("venue") != "arXiv" else None] if x)
            tags = [k for k in as_list(e.get("paradigm")) if k != key]
            for axis in ("form", "hierarchy", "coupling", "improvement_depth"):
                tags += [label[axis].get(v, v).lower() for v in as_list(e.get(axis)) if v not in ("n/a", "unknown", "none")]
            extra = [f"[{LINK_NAMES.get(k, k)}]({u})" for k, u in links.items() if u != main_url]
            line = f"- **{name}**" + (f" ({when})" if when else "") + f". {esc(e.get('summary'))}"
            if tags:
                line += " " + " ".join(f"`{t}`" for t in tags)
            if extra:
                line += " · " + " · ".join(extra)
            if not e.get("verified"):
                line += " *(unchecked)*"
            w(line)
        w("")

    w("## Contributing")
    w("")
    w("The list is data: edit `docs/data/entries.json` (one object per work, tag values from `docs/data/taxonomy.json`), then run")
    w("")
    w("```sh")
    w("python3 scripts/validate.py      # schema and tag vocabulary")
    w("python3 scripts/check_arxiv.py   # titles and dates against the arXiv API")
    w("python3 scripts/build_readme.py  # regenerate this file")
    w("```")
    w("")
    w("To preview the site locally: `python3 -m http.server -d docs 8000`.")
    w("")
    w("## How it was compiled")
    w("")
    checked = sum(1 for e in entries if e.get("verified"))
    conf = {k: sum(1 for e in entries if e.get("tag_confidence") == k) for k in ("high", "medium", "low")}
    w("Entries were collected in December 2026 by AI research agents (Claude) searching the literature in six lanes: Code as Policies, "
      "robot-use agents, recursive self-improvement, harnesses around learned policies, infrastructure and safety, and benchmarks and surveys. "
      "The lanes were merged, de-duplicated and tagged on shared axes. No human has reviewed the entries one by one yet; that is what the review marks on the site are for.")
    w("")
    w(f"- {checked} of {len(entries)} entries were compared against a primary source page during collection, often the abstract only.")
    w("- Every arXiv id was checked against the arXiv API for existence, title and first-version month with `scripts/check_arxiv.py`.")
    w(f"- Tags are a reading of each paper's own description and can be wrong. Each entry carries a confidence: {conf['high']} high, {conf['medium']} medium, {conf['low']} low.")
    w("- Reported numbers are the authors' own, under their own protocols. They are not comparable across papers.")
    w("")
    w("`research_notes/` holds the per-lane entry files and re-tag files the dataset was first built from (`scripts/merge_research.py`). "
      "From here on `docs/data/entries.json` is the source of truth; re-running the merge would overwrite edits made there.")
    w("")
    with open(os.path.join(ROOT, "README.md"), "w", encoding="utf-8") as fh:
        fh.write("\n".join(out))
    print(f"README.md written: {len(entries)} entries in {sum(1 for k in order if groups.get(k))} groups")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Check docs/data/entries.json against docs/data/taxonomy.json.

    python3 scripts/validate.py

Exits 1 on errors (broken structure, duplicate ids, unknown tag values).
Values written as "other:<text>" are allowed and listed as warnings.
"""
import collections
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "docs", "data")


def main():
    with open(os.path.join(DATA, "taxonomy.json"), encoding="utf-8") as fh:
        tax = json.load(fh)
    with open(os.path.join(DATA, "entries.json"), encoding="utf-8") as fh:
        entries = json.load(fh)

    vocab = {ax["id"]: {v["id"] for v in ax["values"]} for ax in tax["axes"]}
    errors, warnings = [], []
    ids = collections.Counter(e.get("id") for e in entries)
    arxiv = collections.Counter(e.get("arxiv") for e in entries if e.get("arxiv"))

    for e in entries:
        who = e.get("id") or e.get("name") or "?"
        for field in ("id", "name", "title", "summary"):
            if not e.get(field):
                errors.append(f"{who}: missing {field}")
        if ids[e.get("id")] > 1:
            errors.append(f"{who}: duplicate id")
        if e.get("arxiv"):
            if not re.fullmatch(r"\d{4}\.\d{4,5}", str(e["arxiv"])):
                errors.append(f"{who}: malformed arXiv id {e['arxiv']!r}")
            elif arxiv[e["arxiv"]] > 1:
                errors.append(f"{who}: arXiv id {e['arxiv']} used by more than one entry")
        if e.get("date") and not re.fullmatch(r"\d{4}(-\d{2})?", str(e["date"])):
            errors.append(f"{who}: date {e['date']!r} is not YYYY-MM")
        if not e.get("date"):
            warnings.append(f"{who}: no date")
        for key, url in (e.get("links") or {}).items():
            if not re.match(r"https?://", str(url)):
                errors.append(f"{who}: link {key} is not an http(s) URL")
        for axis, allowed in vocab.items():
            raw = e.get(axis)
            values = raw if isinstance(raw, list) else ([] if raw in (None, "") else [raw])
            for v in values:
                if v in allowed:
                    continue
                if str(v).startswith("other:"):
                    warnings.append(f"{who}: {axis} = {v}")
                else:
                    errors.append(f"{who}: {axis} has unknown value {v!r}")
        if not e.get("paradigm"):
            errors.append(f"{who}: no keyword (paradigm)")
        if e.get("relevance") not in (1, 2, 3):
            errors.append(f"{who}: relevance must be 1, 2 or 3")

    for line in warnings:
        print("warn ", line)
    for line in errors:
        print("ERROR", line)
    verified = sum(1 for e in entries if e.get("verified"))
    print(f"{len(entries)} entries, {verified} source-checked, {len(warnings)} warnings, {len(errors)} errors")
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()

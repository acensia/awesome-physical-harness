#!/usr/bin/env python3
"""Cross-check every arXiv id in docs/data/entries.json against the arXiv API.

For each id it compares the recorded title and release month with what arXiv
returns, and prints the mismatches. With --fix it rewrites title and date from
arXiv and sets "verified" to false for ids arXiv does not know.

    python3 scripts/check_arxiv.py [--fix]
"""
import difflib
import json
import os
import re
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PATH = os.path.join(ROOT, "docs", "data", "entries.json")
API = "https://export.arxiv.org/api/query?max_results={n}&id_list={ids}"
ATOM = "{http://www.w3.org/2005/Atom}"


def squash(text):
    return re.sub(r"[^a-z0-9]+", " ", str(text or "").lower()).strip()


def fetch(ids):
    url = API.format(n=len(ids), ids=",".join(ids))
    req = urllib.request.Request(url, headers={"User-Agent": "survey-link-checker/1.0"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        root = ET.fromstring(resp.read())
    found = {}
    for entry in root.iter(f"{ATOM}entry"):
        raw_id = (entry.findtext(f"{ATOM}id") or "").rsplit("/abs/", 1)[-1]
        base = re.sub(r"v\d+$", "", raw_id)
        title = " ".join((entry.findtext(f"{ATOM}title") or "").split())
        if not title or title.lower() == "error":
            continue
        authors = [a.findtext(f"{ATOM}name") for a in entry.findall(f"{ATOM}author")]
        found[base] = {
            "title": title,
            "published": (entry.findtext(f"{ATOM}published") or "")[:7],
            "authors": [a for a in authors if a],
        }
    return found


def main():
    fix = "--fix" in sys.argv
    with open(PATH, encoding="utf-8") as fh:
        entries = json.load(fh)
    ids = sorted({e["arxiv"] for e in entries if e.get("arxiv")})
    found = {}
    failed = set()
    for i in range(0, len(ids), 40):
        chunk = ids[i:i + 40]
        for attempt in range(5):
            try:
                found.update(fetch(chunk))
                break
            except Exception as exc:  # rate limit or network trouble: back off, then give up on this chunk
                wait = 20 * (attempt + 1)
                print(f"request failed ({exc}); retrying in {wait}s", file=sys.stderr)
                time.sleep(wait)
        else:
            failed.update(chunk)
        time.sleep(3.2)

    missing = title_diff = date_diff = ok = 0
    for e in entries:
        aid = e.get("arxiv")
        if not aid:
            continue
        meta = found.get(aid)
        if aid in failed:
            print(f"UNCHECKED  {aid}  {e['name']} (the arXiv API did not answer)")
            continue
        if not meta:
            missing += 1
            print(f"NOT FOUND  {aid}  {e['name']}")
            if fix:
                e["verified"] = False
            continue
        ratio = difflib.SequenceMatcher(None, squash(e.get("title")), squash(meta["title"])).ratio()
        if ratio < 0.9:
            title_diff += 1
            print(f"TITLE {ratio:.2f} {aid}  {e['name']}\n    ours : {e.get('title')}\n    arXiv: {meta['title']}")
            if fix and ratio >= 0.5:
                e["title"] = meta["title"]
        if meta["published"] and e.get("date") != meta["published"]:
            date_diff += 1
            print(f"DATE       {aid}  {e['name']}: ours {e.get('date')} vs arXiv {meta['published']}")
            if fix:
                e["date"] = meta["published"]
        if ratio >= 0.9:
            ok += 1
    print(f"{len(ids)} ids: {ok} titles match, {title_diff} title mismatches, {date_diff} date mismatches, {missing} not found")
    if fix:
        with open(PATH, "w", encoding="utf-8") as fh:
            json.dump(entries, fh, ensure_ascii=False, indent=2)
            fh.write("\n")
        print("entries.json updated")


if __name__ == "__main__":
    main()

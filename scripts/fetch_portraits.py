#!/usr/bin/env python3
"""Store the portraits locally, with their credits.

For every person the workbook lists, take the lead image of the Wikipedia
article it cites, save it under assets/portraits/, and record who made it and
under which licence in data/portraits.json (and .js for src/index.html).

Run by scripts/build.py, or on its own:

    python3 scripts/fetch_portraits.py [--refresh]

- Images are downloaded at 500 px from the Wikimedia thumbnail service and, if
  Pillow is installed, re-encoded as 320 px JPEGs to keep the files - and the
  built single-file index.html - small. Without Pillow the thumbnails are kept
  as they come.
- People who are already recorded are skipped, so the script is cheap to re-run
  and works offline once the portraits are in place. --refresh fetches them all.
- A person whose article has no lead image is recorded without a file.
- The script only needs the standard library (Pillow is optional). It talks to
  en.wikipedia.org and commons.wikimedia.org.
"""
from __future__ import annotations

import json
import re
import sys
import time
import urllib.parse
import urllib.request
from html import unescape
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://en.wikipedia.org/w/api.php"
COMMONS = "https://commons.wikimedia.org/w/api.php"
UA = {"User-Agent": "feminists-timeline/1.0 (local static site; portrait fetch; one-off)"}
PORTRAITS_DIR = "assets/portraits"
TARGET_WIDTH = 320
THUMB_WIDTH = 500

try:
    from PIL import Image
except ImportError:                                  # stdlib fallback
    Image = None


def api(base: str, params: dict[str, str]) -> dict:
    url = base + "?" + urllib.parse.urlencode(params)
    for attempt in range(5):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except Exception as err:                     # rate limit or a blip
            wait = 15 * (attempt + 1)
            print(f"  retry in {wait}s ({err})")
            time.sleep(wait)
    raise SystemExit(f"could not reach {base}")


def download(url: str) -> bytes:
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=90) as r:
                return r.read()
        except Exception as err:
            wait = 10 * (attempt + 1)
            print(f"  retry in {wait}s ({err})")
            time.sleep(wait)
    raise SystemExit(f"could not download {url}")


def slug(text: str) -> str:
    text = text.lower().replace("\u2019", "").replace("'", "")
    text = re.sub(r"[^a-z0-9]+", "-", text).strip("-")
    return text[:40].strip("-") or "person"


def follow(alias: dict[str, str], title: str) -> str:
    """Applies a normalisation and then a redirect, the order the API reports them."""
    first = alias.get(title, title)
    return alias.get(first, first)


def page_images(titles: list[str], width: int) -> dict[str, str]:
    """Wikipedia article title -> thumbnail URL."""
    found: dict[str, str] = {}
    for i in range(0, len(titles), 50):
        chunk = titles[i : i + 50]
        q = api(SITE, {
            "action": "query", "format": "json", "prop": "pageimages",
            "piprop": "thumbnail", "pithumbsize": str(width), "redirects": "1",
            "titles": "|".join(chunk),
        }).get("query", {})
        alias: dict[str, str] = {}
        for n in q.get("normalized", []):
            alias[n["from"]] = n["to"]
        for r in q.get("redirects", []):
            alias[r["from"]] = r["to"]
        pages = {pg["title"]: pg for pg in q.get("pages", {}).values()}
        for t in chunk:
            pg = pages.get(follow(alias, t))
            if pg and pg.get("thumbnail"):
                found[t] = pg["thumbnail"]["source"]
        time.sleep(2)
    return found


def strip_html(value: str) -> str:
    return re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", " ", value or ""))).strip()


def file_ref(url: str) -> tuple[str, str] | None:
    """(API to ask, file title) for the repository an image URL points into."""
    base = url.split("?")[0]
    m = re.search(r"/wikipedia/(commons|en)/(?:thumb/)?[0-9a-f]/[0-9a-f]{2}/([^/]+)", base)
    if not m:
        return None
    host = COMMONS if m.group(1) == "commons" else SITE
    return host, urllib.parse.unquote(m.group(2))


def credits(refs: set[tuple[str, str]]) -> dict[tuple[str, str], dict[str, str]]:
    """(API, file title) -> {artist, license, page}."""
    out: dict[tuple[str, str], dict[str, str]] = {}
    for base in sorted({b for b, _ in refs}):
        titles = sorted({t for b, t in refs if b == base})
        for i in range(0, len(titles), 40):
            chunk = titles[i : i + 40]
            asked = [f"File:{t}" for t in chunk]
            q = api(base, {
                "action": "query", "format": "json", "prop": "imageinfo",
                "iiprop": "extmetadata|url", "iiextmetadatafilter": "Artist|LicenseShortName",
                "redirects": "1", "titles": "|".join(asked),
            }).get("query", {})
            alias: dict[str, str] = {}
            for n in q.get("normalized", []):
                alias[n["from"]] = n["to"]
            for r in q.get("redirects", []):
                alias[r["from"]] = r["to"]
            by_title = {pg["title"]: pg for pg in q.get("pages", {}).values()}
            for t, ask in zip(chunk, asked):
                pg = by_title.get(follow(alias, ask))
                ii = (pg or {}).get("imageinfo", [{}])[0]
                meta = ii.get("extmetadata", {})
                artist = strip_html(meta.get("Artist", {}).get("value", ""))
                out[(base, t.replace("_", " "))] = {
                    "artist": artist[:70] + ("…" if len(artist) > 70 else ""),
                    "license": strip_html(meta.get("LicenseShortName", {}).get("value", "")),
                    "page": ii.get("descriptionurl", ""),
                }
            time.sleep(2)
    return out


def save_image(data: bytes, url: str, dest_stem: Path) -> str:
    """Writes the image and returns its file name (relative to assets/portraits)."""
    ext = Path(urllib.parse.urlparse(url).path).suffix.lower() or ".jpg"
    if Image is not None and ext in (".jpg", ".jpeg", ".png", ".webp", ".gif"):
        try:
            import io
            with Image.open(io.BytesIO(data)) as img:
                if img.mode in ("P", "LA", "RGBA"):
                    img = img.convert("RGBA")
                    from PIL import Image as I
                    bg = I.new("RGB", img.size, (244, 239, 230))
                    bg.paste(img, mask=img.split()[-1])
                    img = bg
                else:
                    img = img.convert("RGB")
                if img.width > TARGET_WIDTH:
                    img = img.resize((TARGET_WIDTH, round(img.height * TARGET_WIDTH / img.width)), Image.LANCZOS)
                out = dest_stem.with_suffix(".jpg")
                img.save(out, "JPEG", quality=82, optimize=True, progressive=True)
                return out.name
        except Exception as err:
            print(f"  could not re-encode ({err}); keeping the original")
    out = dest_stem.with_suffix(ext)
    out.write_bytes(data)
    return out.name


def main() -> None:
    refresh = "--refresh" in sys.argv
    people = json.loads((ROOT / "data" / "feminists.json").read_text(encoding="utf-8"))
    data_path = ROOT / "data" / "portraits.json"
    records: dict[str, dict] = {}
    if data_path.exists():
        for rec in json.loads(data_path.read_text(encoding="utf-8")):
            records[str(rec["id"])] = rec

    out_dir = ROOT / PORTRAITS_DIR
    out_dir.mkdir(parents=True, exist_ok=True)

    def known(person: dict) -> bool:
        rec = records.get(str(person["id"]))
        if rec is None or refresh:
            return False
        if rec.get("file") and not (ROOT / rec["file"]).exists():
            return False
        return True

    need_image = [p for p in people if not known(p)]
    # a stored image whose credit was not recorded yet (e.g. after an old run)
    need_credit = [p for p in people if known(p) and records[str(p["id"])].get("file") and not records[str(p["id"])].get("page")]
    todo = need_image + need_credit
    print(f"{len(people)} people, {len(need_image)} to fetch, {len(need_credit)} to credit")

    found = page_images([p["source"] for p in todo], THUMB_WIDTH) if todo else {}
    refs = {ref for url in found.values() if (ref := file_ref(url))}
    meta = credits(refs) if refs else {}

    for person in todo:
        key = str(person["id"])
        rec = records.get(key) or {"id": person["id"], "file": None, "artist": "", "license": "", "page": ""}
        url = found.get(person["source"])
        if url:
            if person in need_image:
                try:
                    saved = save_image(download(url), url, out_dir / f'{person["id"]}-{slug(person["name"])}')
                    rec["file"] = f"{PORTRAITS_DIR}/{saved}"
                    print(f'  ✓ {person["id"]:>3} {person["name"]}')
                except Exception as err:
                    print(f'  ! {person["name"]}: {err}')
            ref = file_ref(url)
            info = meta.get((ref[0], ref[1].replace("_", " ")), {}) if ref else {}
            rec.update(artist=info.get("artist", ""), license=info.get("license", ""), page=info.get("page", ""))
            time.sleep(0.2)
        records[key] = rec

    write(records)
    have = sum(1 for r in records.values() if r.get("file"))
    sized = sum((ROOT / r["file"]).stat().st_size for r in records.values() if r.get("file") and (ROOT / r["file"]).exists())
    print(f"{have} portraits in {PORTRAITS_DIR}, {sized / 1e6:.1f} MB")


def write(records: dict[str, dict]) -> None:
    people = json.loads((ROOT / "data" / "feminists.json").read_text(encoding="utf-8"))
    rows = [records[str(p["id"])] for p in people if str(p["id"]) in records]
    (ROOT / "data" / "portraits.json").write_text(json.dumps(rows, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    head = "// Generated by scripts/fetch_portraits.py. Do not edit.\n"
    local = [{**r, "src": "../" + r["file"] if r.get("file") else None} for r in rows]
    (ROOT / "data" / "portraits.js").write_text(head + "window.PORTRAITS = " + json.dumps(local, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")


if __name__ == "__main__":
    main()

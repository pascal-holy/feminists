#!/usr/bin/env python3
"""Convert historic_feminists.xlsx into the website's data files.

Reads the "Feminists" sheet (one row per person) and the "Milestones" sheet
(dated turning points, if present). Standard library only, so it runs anywhere.
The workbook stores computed columns (Century, Lifespan, Age at death, Status)
as formulas with cached results; the cached results are read, exactly as a
spreadsheet would show them.

Writes, in the output directory:
  feminists.json    the people, plus "workDates" picked out of the key-works text
  feminists.js      the same as `window.FEMINISTS` for src/index.html
  milestones.json   the milestones        } only when the sheet exists
  milestones.js     the same as `window.MILESTONES`

Usage:  python3 scripts/xlsx_to_json.py [path/to/workbook.xlsx] [output directory]
"""
from __future__ import annotations

import json
import re
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
RID = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
SHEET = "Feminists"
MILESTONES_SHEET = "Milestones"

# Header text -> JSON field name
FIELDS = {
    "#": "id",
    "Name": "name",
    "Birth year": "birth",
    "Death year": "death",
    "Century": "century",
    "Lifespan": "lifespan",
    "Age at death": "age",
    "Status": "status",
    "Country / place": "place",
    "Region": "region",
    "Era / wave": "era",
    "Category": "category",
    "Primary focus": "focus",
    "Key works / achievements": "works",
    "Why they matter": "why",
    "Source summary (Wikipedia)": "summary",
    "Source": "source",
    "Date note": "note",
}

MILESTONE_FIELDS = {
    "#": "id",
    "Year": "year",
    "Date note": "date",
    "Milestone": "title",
    "What happened": "what",
    "Era / wave": "era",
    "Region": "region",
    "Kind": "kind",
    "Source": "source",
}

# A year in brackets, e.g. "The Second Sex (1949)" or "(c. 1000–1012)".
PAREN = re.compile(r"\(([^()]{1,40})\)")
TRAILING_WORD = re.compile(r"\b(?:in|from|the|of|and|by|in the year)\s*$")


def col_index(ref: str) -> int:
    """'AB12' -> 27 (zero-based column)."""
    letters = re.match(r"[A-Z]+", ref).group(0)
    n = 0
    for ch in letters:
        n = n * 26 + ord(ch) - 64
    return n - 1


def load_shared_strings(z: zipfile.ZipFile) -> list[str]:
    root = ET.fromstring(z.read("xl/sharedStrings.xml"))
    return ["".join(t.text or "" for t in si.iter(f"{{{NS['m']}}}t")) for si in root.findall("m:si", NS)]


def sheet_path(z: zipfile.ZipFile, name: str) -> str:
    wb = ET.fromstring(z.read("xl/workbook.xml"))
    rels = {r.get("Id"): r.get("Target") for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))}
    for s in wb.find("m:sheets", NS):
        if s.get("name") == name:
            target = rels[s.get(RID)]
            return target.lstrip("/") if target.startswith("/") else "xl/" + target
    raise SystemExit(f"sheet {name!r} not found")


def read_rows(z: zipfile.ZipFile, path: str, shared: list[str]) -> list[dict[int, object]]:
    root = ET.fromstring(z.read(path))
    rows = []
    for row in root.find("m:sheetData", NS).findall("m:row", NS):
        cells: dict[int, object] = {}
        for c in row.findall("m:c", NS):
            kind, v, inline = c.get("t"), c.find("m:v", NS), c.find("m:is", NS)
            if kind == "inlineStr":
                value: object = "".join(t.text or "" for t in inline.iter(f"{{{NS['m']}}}t")) if inline is not None else None
            elif v is None:
                continue
            elif kind == "s":
                value = shared[int(v.text)]
            elif kind == "str":
                value = v.text
            elif kind == "b":
                value = v.text == "1"
            else:
                text = v.text
                value = int(text) if re.fullmatch(r"-?\d+", text) else float(text)
            if value is not None:
                cells[col_index(c.get("r"))] = value
        rows.append(cells)
    return rows


def as_int(value: object) -> int | None:
    return int(value) if isinstance(value, (int, float)) else None


def read_table(z: zipfile.ZipFile, shared: list[str], name: str, fields: dict[str, str], numbers: tuple[str, ...]) -> list[dict[str, object]]:
    rows = read_rows(z, sheet_path(z, name), shared)
    header = {i: str(v).strip() for i, v in rows[0].items()}
    missing = [h for h in fields if h not in header.values()]
    if missing:
        raise SystemExit(f"sheet {name!r} is missing columns: {missing}")
    col = {i: fields[h] for i, h in header.items() if h in fields}
    records = []
    for cells in rows[1:]:
        if not cells.get(1):
            continue
        rec: dict[str, object] = {}
        for i, field in col.items():
            value = cells.get(i)
            if field in numbers:
                value = as_int(value)
            elif value is not None:
                value = str(value).strip()
            rec[field] = value
        records.append(rec)
    return records


def work_dates(works: str | None) -> list[dict[str, object]]:
    """Years picked out of the "Key works / achievements" text.

    Handles years in brackets (the usual form, including ranges such as
    "(c. 1000–1012)") and bare years in the same clause ("executed 1907").
    """
    out: list[dict[str, object]] = []
    seen: set[tuple[int, str]] = set()

    def add(year: int, label: str) -> None:
        label = TRAILING_WORD.sub("", label).strip(" ,;:.\u201c\u201d\"'")
        if not label or (year, label) in seen:
            return
        seen.add((year, label))
        out.append({"year": year, "work": label[:90]})

    for clause in (works or "").split(";"):
        for m in PAREN.finditer(clause):
            ym = re.search(r"(?<!\d)(\d{3,4})(?!\d)", m.group(1))
            if ym:
                add(int(ym.group(1)), clause[: m.start()])
        bare = PAREN.sub("", clause)
        for m in re.finditer(r"(?<!\d)([12]\d{3})(?!\d)", bare):
            year = int(m.group(1))
            if year <= 2029:
                add(year, bare[: m.start()])
    out.sort(key=lambda d: (d["year"], d["work"]))
    return out


def convert(src: Path, out_dir: Path) -> tuple[int, int]:
    """Reads the workbook and writes the data files. Returns (people, milestones)."""
    with zipfile.ZipFile(src) as z:
        shared = load_shared_strings(z)
        people = read_table(z, shared, SHEET, FIELDS, ("id", "birth", "death", "age"))
        milestones: list[dict[str, object]] = []
        try:
            milestones = read_table(z, shared, MILESTONES_SHEET, MILESTONE_FIELDS, ("id", "year"))
        except SystemExit:
            pass   # an older workbook without the sheet still converts

    for person in people:
        person["workDates"] = work_dates(person.get("works"))
    milestones.sort(key=lambda m: (m["year"] or 0, m["id"] or 0))

    out_dir.mkdir(parents=True, exist_ok=True)
    head = "// Generated by scripts/xlsx_to_json.py from historic_feminists.xlsx. Do not edit.\n"

    def write(name: str, records: list[dict[str, object]], window: str) -> None:
        (out_dir / f"{name}.json").write_text(json.dumps(records, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        (out_dir / f"{name}.js").write_text(head + f"window.{window} = " + json.dumps(records, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")

    write("feminists", people, "FEMINISTS")
    write("milestones", milestones, "MILESTONES")
    return len(people), len(milestones)


def main() -> None:
    here = Path(__file__).resolve().parent.parent
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else here / "historic_feminists.xlsx"
    out_dir = Path(sys.argv[2]) if len(sys.argv) > 2 else here / "data"
    people, milestones = convert(src, out_dir)
    print(f"wrote {people} people and {milestones} milestones to {out_dir}")


if __name__ == "__main__":
    main()

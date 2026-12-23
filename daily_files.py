"""One JSON file per day, plus an index, as a second kind of backup.

Each day file holds that day's records from every table, so a damaged file can only ever
lose that one day. index.json lists every day file with a fingerprint (sha256) and row counts,
so a damaged or edited file is noticed and skipped instead of being loaded.
Things that do not belong to a day (products, prices, settings) go in _shared.json.
"""
from datetime import datetime
import hashlib
import json
import os
from pathlib import Path
import sqlite3

SHARED = "_shared"


def _day_of(columns, row):
    for name in ("business_date", "created_at", "recorded_at"):
        if name in columns:
            value = row[columns.index(name)]
            if isinstance(value, str) and len(value) >= 10 and value[4] == "-" and value[7] == "-":
                return value[:10]
    return SHARED


def _plain(value):
    return value.hex() if isinstance(value, bytes) else value


def collect_days(db_file):
    """Return {day: {table: {"columns": [...], "rows": [[...]]}}} read from a database file."""
    connection = sqlite3.connect(db_file)
    connection.execute("PRAGMA query_only = 1")
    days = {}
    try:
        tables = [name for (name,) in connection.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
        for table in tables:
            cursor = connection.execute(f'SELECT * FROM "{table}" ORDER BY rowid')
            columns = [item[0] for item in cursor.description]
            for row in cursor:
                day = _day_of(columns, row)
                entry = days.setdefault(day, {}).setdefault(table, {"columns": columns, "rows": []})
                entry["rows"].append([_plain(value) for value in row])
    finally:
        connection.close()
    return days


def _write(path, text):
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(text, encoding="utf-8")
    os.replace(temp, path)


def export_days(db_file, folder):
    """Write the day files that changed since last time and refresh index.json. Returns how many changed."""
    folder = Path(folder)
    target = folder / "days"
    target.mkdir(parents=True, exist_ok=True)
    try:
        previous = json.loads((folder / "index.json").read_text(encoding="utf-8")).get("days", {})
    except (OSError, ValueError):
        previous = {}
    days = collect_days(db_file)
    index, changed = {}, 0
    for day, tables in days.items():
        text = json.dumps({"date": day, "tables": tables}, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        digest = hashlib.sha256(text.encode("utf-8")).hexdigest()
        path = target / f"{day}.json"
        if previous.get(day, {}).get("sha256") != digest or not path.exists():
            _write(path, text)
            changed += 1
        index[day] = {"file": f"days/{day}.json", "sha256": digest,
                      "rows": {table: len(item["rows"]) for table, item in tables.items()}}
    for day in set(previous) - set(index):  # a day with no records left
        (target / f"{day}.json").unlink(missing_ok=True)
        changed += 1
    _write(folder / "index.json", json.dumps({"saved": datetime.now().isoformat(timespec="seconds"), "days": index},
                                              ensure_ascii=False, sort_keys=True, indent=1))
    return changed


def read_days(folder):
    """Load every day file that passes its fingerprint check. Returns (days, problems)."""
    folder = Path(folder)
    problems, days = [], {}
    try:
        index = json.loads((folder / "index.json").read_text(encoding="utf-8"))["days"]
    except (OSError, ValueError, KeyError):
        index = None
        problems.append("index.json is missing or damaged; reading the day files without checking them")
    names = sorted(index) if index is not None else sorted(p.stem for p in (folder / "days").glob("*.json"))
    for day in names:
        path = folder / "days" / f"{day}.json"
        try:
            text = path.read_text(encoding="utf-8")
            if index is not None and hashlib.sha256(text.encode("utf-8")).hexdigest() != index[day]["sha256"]:
                raise ValueError("does not match the index")
            days[day] = json.loads(text)["tables"]
        except (OSError, ValueError, KeyError) as exc:
            problems.append(f"{day}.json skipped ({exc})")
    return days, problems


def restore_days(folder, db_file):
    """Fill an empty, freshly created database from the day files. Returns (rows_restored, problems)."""
    days, problems = read_days(folder)
    connection = sqlite3.connect(db_file)
    restored = 0
    try:
        triggers = [sql for (sql,) in connection.execute("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND sql IS NOT NULL")]
        names = [name for (name,) in connection.execute("SELECT name FROM sqlite_master WHERE type = 'trigger'")]
        for name in names:  # triggers write history and numbers; they must not run on restored rows
            connection.execute(f'DROP TRIGGER "{name}"')
        for day in sorted(days):
            for table, item in days[day].items():
                columns = item["columns"]
                marks = ",".join("?" * len(columns))
                names_sql = ",".join(f'"{c}"' for c in columns)
                connection.executemany(f'INSERT OR REPLACE INTO "{table}" ({names_sql}) VALUES ({marks})', item["rows"])
                restored += len(item["rows"])
        for sql in triggers:
            connection.execute(sql)
        connection.commit()
    finally:
        connection.close()
    return restored, problems

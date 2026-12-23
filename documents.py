import json
from datetime import date, datetime
from hashlib import sha256

from ledger_fields import InputError, PACK_KG, entry_id, numeric_field


DOCUMENT_SCHEMA = """
CREATE TABLE IF NOT EXISTS print_documents (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, business_date TEXT NOT NULL,
    created_at TEXT NOT NULL, payload TEXT NOT NULL
);
"""
DENOMINATIONS = (1000, 500, 200, 100, 50, 20, 10, 5, 1)


def insert_record(connection, table, values):
    columns = ", ".join(values)
    placeholders = ", ".join("?" for _ in values)
    connection.execute(f"INSERT INTO {table} ({columns}) VALUES ({placeholders})", tuple(values.values()))


def daily_rows(connection, table, day):
    return connection.execute(
        f"SELECT * FROM {table} WHERE business_date = ? AND deleted_at IS NULL ORDER BY created_at, id", (day,)
    )


def rice_count(connection):
    # Packed sizes only (50/25/10/5 KLS), as the count of sacks or packs left; loose KLS is left out.
    rows = connection.execute("SELECT name, weight_class, stock FROM products WHERE stock IS NOT NULL")
    rows = sorted((row for row in rows if row["weight_class"] in PACK_KG),
                  key=lambda row: (row["name"].casefold(), -PACK_KG[row["weight_class"]]))
    names = [row["name"].casefold() for row in rows]
    # Name only; the size is added just when one name comes in more than one size, so the lines stay apart.
    return [{"name": row["name"] if names.count(row["name"].casefold()) == 1 else f'{row["name"]} {PACK_KG[row["weight_class"]]}',
             # 25 KLS sacks are counted as 50 KLS (two 25s make one 50); other sizes stay as counted.
             "qty": row["stock"] / 2 if row["weight_class"] == "25 KLS" else row["stock"]} for row in rows]


def daily_snapshot(connection, day):
    sales = []
    others = []
    for sale in daily_rows(connection, "sales", day):
        weight = sale["weight_class"]
        if sale["purpose"] not in ("SALES", "RESERVE"):
            # Others (no money): only the quantity and product name are printed.
            others.append({"name": sale["product"], "qty": sale["qty"], "unit": "kg" if weight == "KLS" else ""})
            continue
        # Every sale is its own line on the report (nothing is added together).
        qty = sale["qty"]
        if sale["purpose"] == "RESERVE":
            # Reserved rice counts as sold today, but only the amount paid so far counts as money.
            cents = sale["deposit_cents"]
            if sale["reservation_state"] == "canceled":
                qty = 0
        else:
            cents = sale["total_cents"]
            if sale["reservation_id"]:
                qty = None  # a later payment on a reservation: the rice was already counted when it was reserved
        sales.append({"name": sale["product"], "qty": qty, "cents": cents, "unit": "kg" if weight == "KLS" else ""})
    return {
        "sales": sales,
        "others": others,
        "rice_count": rice_count(connection),
        "expenses": [{"name": row["description"], "cents": row["amount_cents"]}
                     for row in daily_rows(connection, "expenses", day)],
        "milling": [{"name": "Milling Service", "qty": row["kilos_milli"] / 1000, "cents": row["fee_cents"]}
                    for row in daily_rows(connection, "cono", day)],
    }


def cash_snapshot(counts):
    if not isinstance(counts, dict) or set(counts) != {str(value) for value in DENOMINATIONS}:
        raise InputError("Enter the counts for the nine cash denominations.")
    cash = []
    for value in DENOMINATIONS:
        count = numeric_field(counts, str(value), f"₱{value:,} count", 0, default=0)
        cash.append({"name": value, "qty": count, "cents": value * count * 100})
    total = sum(line["cents"] for line in cash)
    if total > 99_999_999_999:
        raise InputError("The cash total cannot exceed ₱999,999,999.99.")
    return {"cash": cash, "total": total}


def report_version(payload):
    return sha256(json.dumps(payload, sort_keys=True).encode("utf-8")).hexdigest()


def current_day(data):
    day = date.today().isoformat()
    if data.get("business_date") != day:
        raise InputError("The date changed. Reload MDR - RICE STORE and verify today's cash count.")
    return day


def preview_report(connection, data):
    day = current_day(data)
    return day, {**cash_snapshot(data.get("counts")), **daily_snapshot(connection, day)}


def save_document(connection, kind, data):
    record_id = entry_id(data)
    payload = cash_snapshot(data.get("counts"))
    if kind == "remit" and payload["total"] == 0:
        raise InputError("Count the cash you want to remit first.")
    existing = connection.execute("SELECT * FROM print_documents WHERE id = ?", (record_id,)).fetchone()
    if existing:
        saved = json.loads(existing["payload"])
        if (existing["kind"] != kind or saved["cash"] != payload["cash"]
                or (data.get("preview_version") and report_version(saved) != data["preview_version"])):
            raise InputError("This document was already saved with different values.")
        if kind == "remit" and connection.execute(
            "SELECT deleted_at FROM expenses WHERE id = ?", (record_id,)
        ).fetchone()["deleted_at"]:
            raise InputError("This remit was removed. Start a new remit.")
        return record_id, False
    day = current_day(data)
    created = datetime.now().astimezone().isoformat(timespec="microseconds")
    if kind == "report":
        payload.update(daily_snapshot(connection, day))
        if data.get("preview_version") and data["preview_version"] != report_version(payload):
            raise InputError("Today's entries changed. Refresh the receipt preview before saving.")
    else:
        insert_record(connection, "expenses", dict(
            id=record_id, business_date=day, created_at=created, description="REMIT",
            category="remit", amount_cents=payload["total"],
        ))
    insert_record(connection, "print_documents", dict(
        id=record_id, kind=kind, business_date=day, created_at=created, payload=json.dumps(payload),
    ))
    return record_id, True

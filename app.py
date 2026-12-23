import argparse
from contextlib import contextmanager
from datetime import date, datetime
import json
import os
from pathlib import Path
import socket
import sqlite3
from threading import Lock, Thread
import shutil
import time

from flask import Flask, abort, jsonify, render_template, request

from daily_files import export_days, restore_days
from documents import DOCUMENT_SCHEMA, cash_snapshot, rice_count, insert_record, preview_report, report_version, save_document
from excel_bridge import ExcelError, list_workbooks
from exporting import EXPORT_SCHEMA, export_day, mark_day_done, unmark_day_done, reset_day, reset_pending, snapshot_legacy_exports
from ledger_fields import InputError, PACK_KG, business_date_field, entry_id, numeric_field, text_field
from milling import DEFAULT_CATALOG, invoice_catalog, make_invoice, normalize_catalog, parse_catalog, parse_service
from record_history import history_details, install_history


ROOT = Path(__file__).resolve().parent
LOCAL_HOST = "mdrricemillsales.localhost"
LOCAL_COM_HOST = "mdrricemillsales.com"
SHORT_HOST = "mdrricemillsales"  # works after "Set up short address.bat" maps it to this PC
BACKUP_SETTING = ROOT / "data" / "backup-folder.txt"


def backup_folder():
    try:
        folder = Path(BACKUP_SETTING.read_text(encoding="utf-8").strip())
    except OSError:
        return None
    return folder if folder.is_dir() else None


def backup_once(db_file, folder):
    """Save a safe copy of the records into the cloud folder: the newest copy plus one copy per day."""
    stamp = date.today().isoformat()
    temp = folder / "rice-ledger-copying.tmp"
    warning = folder / "WARNING - records damaged.txt"
    healthy = False
    source = sqlite3.connect(db_file)
    target = sqlite3.connect(temp)
    try:
        source.backup(target)
        target.execute("PRAGMA journal_mode=DELETE")  # one self-contained file, safe to sync
        healthy = target.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    except sqlite3.DatabaseError:
        healthy = False
    finally:
        target.close()
        source.close()
    if not healthy:
        # Never overwrite good copies with a damaged one.
        temp.unlink(missing_ok=True)
        warning.write_text(datetime.now().strftime("The records on the shop PC failed a health check at %Y-%m-%d %H:%M.\n"
                           "No new copy was saved. Your older copies in this folder are untouched.\n"
                           "Restore the newest good one with 'Restore from cloud backup.bat'.\n"), encoding="utf-8")
        raise RuntimeError("records failed the health check; kept the older copies")
    warning.unlink(missing_ok=True)
    try:
        export_days(temp, folder / "daily files")
    except Exception as exc:  # the database copy above is the main backup
        print(f"Daily files skipped: {exc}")
    daily = folder / f"rice-ledger-{stamp}.sqlite3"
    shutil.copyfile(temp, daily)
    os.replace(temp, folder / "rice-ledger-latest.sqlite3")
    for old in sorted(folder.glob("rice-ledger-20*.sqlite3"))[:-30]:  # keep the last 30 days
        old.unlink(missing_ok=True)
    (folder / "last-backup.txt").write_text(datetime.now().strftime("Last backup: %Y-%m-%d %H:%M:%S\n"), encoding="utf-8")


def backup_loop(db_file):
    """Every few minutes, if the records changed, copy them to the cloud folder (set up with 'Set up cloud backup.bat')."""
    last_change, last_time = None, 0.0
    while True:
        try:
            folder = backup_folder()
            if folder:
                changed = max((p.stat().st_mtime for p in (db_file, Path(f"{db_file}-wal")) if p.exists()), default=0)
                if (changed != last_change or last_time == 0.0) and time.time() - last_time >= BACKUP_EVERY:
                    backup_once(db_file, folder)
                    last_change, last_time = changed, time.time()
        except Exception as exc:  # never let a backup problem stop the app
            print(f"Cloud backup skipped: {exc}")
        time.sleep(30)


BACKUP_EVERY = int(os.environ.get("MDR_BACKUP_EVERY", "300"))
EXCEL_WAIT_SECONDS = int(os.environ.get("MDR_EXCEL_WAIT", "15"))
BUSY_MESSAGE = ("Excel is not answering. Look at Excel for a small message box (Save changes? Protected View? "
                "a cell being edited), close it, then press the button again. If it still fails, close Excel "
                "completely and open this month\u2019s file again.")
_stuck_excel = []


def run_excel(work, *args):
    """Run spreadsheet work on its own thread, so a frozen Excel can never freeze this app."""
    if _stuck_excel and _stuck_excel[0].is_alive():
        raise ExcelError(BUSY_MESSAGE)
    _stuck_excel.clear()
    box = {}

    def target():
        try:
            box["value"] = work(*args)
        except BaseException as exc:  # handed back to the request below
            box["error"] = exc

    thread = Thread(target=target, daemon=True)
    thread.start()
    thread.join(EXCEL_WAIT_SECONDS)
    if thread.is_alive():
        _stuck_excel.append(thread)
        raise ExcelError(BUSY_MESSAGE)
    if "error" in box:
        raise box["error"]
    return box["value"]


REFUNDS_SCHEMA = """
CREATE TABLE IF NOT EXISTS refunds (
    id TEXT PRIMARY KEY, sale_id TEXT, replacement_id TEXT,
    business_date TEXT NOT NULL, created_at TEXT NOT NULL, product TEXT NOT NULL,
    basis TEXT NOT NULL, quantity_milli INTEGER NOT NULL, coverage INTEGER NOT NULL,
    credit_cents INTEGER NOT NULL, cash_cents INTEGER NOT NULL, request_json TEXT NOT NULL,
    valued_coverage INTEGER, missing_kilos_milli INTEGER NOT NULL DEFAULT 0, sales_id TEXT
)"""
SCHEMA = f"""
CREATE TABLE IF NOT EXISTS sales (
    id TEXT PRIMARY KEY, business_date TEXT NOT NULL, created_at TEXT NOT NULL,
    qty INTEGER NOT NULL, product TEXT NOT NULL, sacks INTEGER NOT NULL,
    kilos_milli INTEGER NOT NULL, discount_cents INTEGER NOT NULL, total_cents INTEGER NOT NULL,
    comment TEXT NOT NULL, workbook_path TEXT, excel_row INTEGER, sync_error TEXT
);
CREATE TABLE IF NOT EXISTS expenses (
    id TEXT PRIMARY KEY, business_date TEXT NOT NULL, created_at TEXT NOT NULL,
    description TEXT NOT NULL, category TEXT NOT NULL, amount_cents INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS cono (
    id TEXT PRIMARY KEY, business_date TEXT NOT NULL, created_at TEXT NOT NULL,
    customer TEXT NOT NULL, kilos_milli INTEGER NOT NULL, fee_cents INTEGER NOT NULL,
    comment TEXT NOT NULL, invoice TEXT
);
CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, weight_class TEXT NOT NULL,
    price_cents INTEGER NOT NULL, stock INTEGER, UNIQUE(name COLLATE NOCASE, weight_class)
);
CREATE TABLE IF NOT EXISTS product_history (
    id INTEGER PRIMARY KEY, product_id TEXT NOT NULL, recorded_at TEXT NOT NULL,
    action TEXT NOT NULL, before_json TEXT, after_json TEXT
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
{REFUNDS_SCHEMA};
CREATE TABLE IF NOT EXISTS sales_day_counters (business_date TEXT PRIMARY KEY, next_number INTEGER NOT NULL);
"""
ORDER = " ORDER BY business_date DESC, created_at DESC, id DESC"
WEIGHT_CLASSES = ("50 KLS", "25 KLS", "10 KLS", "5 KLS", "KLS")
PURPOSES = ("SALES", "BOX", "CONO", "DONATION", "RESERVE", "OTHERS")  # OTHERS: no price, rice leaves stock, the note says why
ACTIVE_DOCUMENT = "(kind <> 'remit' OR id IN (SELECT id FROM expenses WHERE deleted_at IS NULL AND category = 'remit'))"
RECORD_TYPES = ("sales", "expenses", "cono", "products")


def migrate(connection):
    changes = {kind: {"revision": "INTEGER NOT NULL DEFAULT 0"} for kind in RECORD_TYPES}
    for kind in ("sales", "expenses", "cono"):
        changes[kind]["deleted_at"] = "TEXT"
    changes["sales"].update(product_id="TEXT", weight_class="TEXT", unit_price_cents="INTEGER",
                            stock_units="INTEGER NOT NULL DEFAULT 0", refund_credit_cents="INTEGER NOT NULL DEFAULT 0",
                            purpose="TEXT NOT NULL DEFAULT 'SALES'", box_product_id="TEXT",
                            box_kilos_milli="INTEGER NOT NULL DEFAULT 0", sales_id="TEXT",
                            deposit_cents="INTEGER NOT NULL DEFAULT 0", prepaid_cents="INTEGER NOT NULL DEFAULT 0",
                            reservation_state="TEXT", reservation_id="TEXT", resolution_id="TEXT")
    changes["products"]["returned_kilos_milli"] = "INTEGER NOT NULL DEFAULT 0"
    changes["products"]["loose_stock_milli"] = "INTEGER"
    changes["refunds"] = {"valued_coverage": "INTEGER", "missing_kilos_milli": "INTEGER NOT NULL DEFAULT 0", "sales_id": "TEXT"}
    changes["product_history"] = {"sold_quantity": "REAL"}
    changes["cono"]["invoice"] = "TEXT"
    changes["cono"]["reference_no"] = "TEXT"
    changes["excel_exports"] = {"record_revision": "INTEGER NOT NULL DEFAULT 0", "business_date": "TEXT",
                                "written_json": "TEXT"}
    for table, columns in changes.items():
        present = {row["name"] for row in connection.execute(f"PRAGMA table_info({table})")}
        for name, sql_type in columns.items():
            if name not in present:
                connection.execute(f"ALTER TABLE {table} ADD COLUMN {name} {sql_type}")

    if connection.execute("PRAGMA user_version").fetchone()[0] < 1:
        catalog = get_catalog(connection)
        if all(line["name"].casefold() != "darak (d2)" for line in catalog["deductions"]):
            updated = {**catalog, "version": catalog["version"] + 1,
                       "deductions": [*catalog["deductions"], {"name": "Darak (D2)", "rate": None}]}
            connection.execute("UPDATE settings SET value = ? WHERE key = 'milling_catalog'", (json.dumps(updated),))
        connection.execute("PRAGMA user_version = 1")
    connection.execute("CREATE UNIQUE INDEX IF NOT EXISTS sales_number ON sales(sales_id)")
    if connection.execute("PRAGMA user_version").fetchone()[0] < 2:
        transactions = connection.execute(
            "SELECT 'sales' AS source, id, business_date, created_at FROM sales WHERE sales_id IS NULL "
            "UNION ALL SELECT 'refunds', id, business_date, created_at FROM refunds WHERE sales_id IS NULL "
            "ORDER BY business_date, created_at, source, id"
        ).fetchall()
        for transaction in transactions:
            try:
                number = next_sales_id(connection, transaction["business_date"])
            except InputError:
                continue
            connection.execute(f'UPDATE {transaction["source"]} SET sales_id = ? WHERE id = ?',
                               (number, transaction["id"]))
        connection.execute("PRAGMA user_version = 2")

    if connection.execute("PRAGMA user_version").fetchone()[0] < 3:
        refund_columns = connection.execute("PRAGMA table_info(refunds)").fetchall()
        if any(col["name"] == "sale_id" and col["notnull"] for col in refund_columns):
            columns = ", ".join(col["name"] for col in refund_columns)
            connection.execute("ALTER TABLE refunds RENAME TO refunds_before_receiptless")
            connection.execute(REFUNDS_SCHEMA)
            connection.execute(f"INSERT INTO refunds ({columns}) SELECT {columns} FROM refunds_before_receiptless")
            connection.execute("DROP TABLE refunds_before_receiptless")
        connection.execute("PRAGMA user_version = 3")
    connection.execute("CREATE INDEX IF NOT EXISTS refunds_sale_id ON refunds(sale_id)")
    connection.execute("CREATE INDEX IF NOT EXISTS refunds_replacement_id ON refunds(replacement_id)")
    connection.execute("CREATE UNIQUE INDEX IF NOT EXISTS refund_number ON refunds(sales_id)")
    refund_columns = {column["name"] for column in connection.execute("PRAGMA table_info(refunds)")}
    for name, sql_type in {
        "deleted_at": "TEXT", "return_product_id": "TEXT", "return_weight_class": "TEXT",
        "restock_field": "TEXT", "restock_units": "INTEGER",
    }.items():
        if name not in refund_columns:
            connection.execute(f"ALTER TABLE refunds ADD COLUMN {name} {sql_type}")
    version = connection.execute("PRAGMA user_version").fetchone()[0]
    if version < 5:
        for operation in ("insert", "update"):
            connection.execute(f"DROP TRIGGER IF EXISTS history_cono_{operation}")
    install_history(connection, import_products=version < 4)
    if version < 5:
        snapshot_legacy_exports(connection)
        connection.execute("PRAGMA user_version = 5")


def next_sales_id(connection, day):
    row = connection.execute("SELECT next_number FROM sales_day_counters WHERE business_date = ?", (day,)).fetchone()
    number = row["next_number"] if row else 0
    if number >= 1000:
        raise InputError("All 1,000 sales and refund IDs for this date have been used.")
    connection.execute(
        "INSERT INTO sales_day_counters VALUES (?, ?) ON CONFLICT(business_date) DO UPDATE SET next_number = excluded.next_number",
        (day, number + 1),
    )
    return f'{day[2:].replace("-", "")}{number:03d}'


def get_catalog(connection):
    row = connection.execute("SELECT value FROM settings WHERE key = 'milling_catalog'").fetchone()
    return normalize_catalog(json.loads(row["value"])) if row else DEFAULT_CATALOG


def record_dict(row):
    record = dict(row)
    if record.get("invoice"):
        record["invoice"] = json.loads(record["invoice"])
    return record


def log_product_change(connection, action, *, before=None, after=None, sold_quantity=None):
    snapshot = after if after is not None else before
    connection.execute(
        "INSERT INTO product_history (product_id, recorded_at, action, before_json, after_json, sold_quantity) "
        "VALUES (?, ?, ?, ?, ?, ?)",
        (snapshot["id"], datetime.now().astimezone().isoformat(timespec="microseconds"), action,
         json.dumps(dict(before)) if before is not None else None,
         json.dumps(dict(after)) if after is not None else None, sold_quantity),
    )


def adjust_stock(connection, product, change, action, field="stock"):
    previous = product[field] or 0
    stock = previous + change
    if stock < 0:
        available = f"{previous / 1000:,.3f}".rstrip("0").rstrip(".") + " kg" if field == "loose_stock_milli" else f"{previous:,}"
        raise InputError(f'Only {available} in stock for {product["name"]} ({product["weight_class"]}).')
    if stock > (999_999_999_999 if field == "loose_stock_milli" else 999_999_999):
        raise InputError(f'The adjustment would exceed the stock limit for {product["name"]}.')
    connection.execute(f"UPDATE products SET {field} = ?, revision = revision + 1 WHERE id = ?",
                       (stock, product["id"]))
    log_product_change(connection, action, before=product,
                       after={**dict(product), field: stock, "revision": product["revision"] + 1})


def get_product(connection, product_id):
    return connection.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()


def has_box_transfer(connection, product_id):
    return connection.execute(
        "SELECT 1 FROM sales WHERE purpose = 'BOX' AND deleted_at IS NULL "
        "AND (product_id = ? OR box_product_id = ?) LIMIT 1", (product_id, product_id)
    ).fetchone() is not None


def has_reservation(connection, product_id):
    return connection.execute(
        "SELECT 1 FROM sales WHERE product_id = ? AND reservation_state = 'active' AND deleted_at IS NULL LIMIT 1",
        (product_id,),
    ).fetchone() is not None


def apply_box_transfer(connection, values, existing):
    old_id = existing["box_product_id"] if existing else None
    new_id = values["box_product_id"] if values else None
    old_weight = existing["box_kilos_milli"] if old_id else 0
    new_weight = values["box_kilos_milli"] if new_id else 0
    if old_id == new_id and old_weight == new_weight:
        return
    if old_id and old_id != new_id:
        adjust_stock(connection, get_product(connection, old_id), -old_weight, "BOX transfer reversed", "loose_stock_milli")
    if new_id:
        change = new_weight - (old_weight if old_id == new_id else 0)
        adjust_stock(connection, get_product(connection, new_id), change, "BOX transfer", "loose_stock_milli")


def update_sale_stock(connection, values, existing, action):
    """Track the units this sale actually deducted, including edits after a migration."""
    previous_id = existing["product_id"] if existing else None
    previous_units = existing["stock_units"] if existing else 0
    product_id = values["product_id"] if values else None
    weighed = values and values["weight_class"] == "KLS"
    field = "loose_stock_milli" if weighed else "stock"
    same_inventory = existing and previous_id == product_id and (existing["weight_class"] == "KLS") == weighed
    if previous_units and not same_inventory:
        previous = get_product(connection, previous_id)
        previous_field = "loose_stock_milli" if existing["weight_class"] == "KLS" else "stock"
        if previous and previous[previous_field] is not None:
            adjust_stock(connection, previous, previous_units, action, previous_field)

    if not product_id:
        return 0
    product = get_product(connection, product_id)
    if not product or product[field] is None:
        if values["purpose"] != "SALES":
            raise InputError("Choose a product with tracked stock for this purpose.")
        return 0
    # Pre-existing sales have no applied units. Only later quantity increases draw stock.
    requested = round(values["qty"] * 1000) if weighed else values["qty"]
    if same_inventory:
        previous_qty = round(existing["qty"] * 1000) if weighed else existing["qty"]
        units = max(0, previous_units + requested - previous_qty)
        change = previous_units - units
    else:
        units = requested
        change = -units
    if change:
        adjust_stock(connection, product, change, action, field)
    return units


def sale_fields(connection, data, existing, editing):
    chosen = text_field(data, "product_selection", "product", 36, required=False) or "other"
    purpose = data.get("purpose", existing["purpose"] if existing else "SALES")
    if purpose not in PURPOSES:
        raise InputError("Choose a purpose for this transaction.")
    if purpose != "SALES" and chosen == "other":
        raise InputError("Choose a registered product for this stock movement.")
    if existing and purpose != existing["purpose"] and "RESERVE" in (purpose, existing["purpose"]):
        raise InputError("Use Complete or Cancel on a reservation.")
    priced = purpose in ("SALES", "RESERVE")
    keep_product = existing is not None and (
        chosen == "current" or (not editing and chosen == existing["product_id"]))
    if keep_product:
        name, product_id, weight = existing["product"], existing["product_id"], existing["weight_class"]
        unit_price = existing["unit_price_cents"]
        if purpose == "SALES" and existing["purpose"] != "SALES":
            selected = get_product(connection, product_id)
            if not selected:
                raise InputError("Choose a current product to price this sale.")
            unit_price = selected["price_cents"]
    elif chosen == "other":
        name, product_id, weight = text_field(data, "product", "product name", 140), None, None
        unit_price = numeric_field(data, "unit_price_cents", "unit price", 2)
    else:
        selected = get_product(connection, chosen)
        if not selected:
            raise InputError("Choose a product from the register or select Other product.")
        name, product_id, weight = selected["name"], selected["id"], selected["weight_class"]
        unit_price = selected["price_cents"]
        if priced and data.get("unit_price_cents") not in (None, "") and numeric_field(
            data, "unit_price_cents", "unit price", 2
        ) != unit_price:
            raise InputError("The product price changed. Reload the register and reopen the form.")

    by_weight = weight == "KLS"
    units = numeric_field(data, "qty", "kilograms" if by_weight else "quantity", 3 if by_weight else 0, positive=True)
    qty = units / 1000 if by_weight else units
    target_id = None
    box_milli = 0
    if purpose == "BOX":
        target_id = (data.get("box_product_id") or "").strip()
        if not target_id:
            # The loose product with the same name receives the rice (no need to choose it).
            if existing and existing["box_product_id"] and existing["product_id"] == product_id:
                target_id = existing["box_product_id"]
            else:
                matches = connection.execute(
                    "SELECT id FROM products WHERE weight_class = 'KLS' AND name = ?", (name,)).fetchall()
                if not matches:  # no same-name product: use the only loose product if there is just one
                    matches = connection.execute("SELECT id FROM products WHERE weight_class = 'KLS'").fetchall()
                if len(matches) != 1:
                    raise InputError(f"Add a loose (KLS) product named “{name}” first. The rice is moved into it.")
                target_id = matches[0]["id"]
        destination = get_product(connection, target_id)
        if weight not in PACK_KG or not destination or destination["weight_class"] != "KLS":
            raise InputError("Choose a packaged source and a registered KLS product to receive the rice.")
        box_milli = units * PACK_KG[weight] * 1000
    sacks = qty * {"50 KLS": 1, "25 KLS": 0.5}.get(weight, 0)
    kilos = qty * {"10 KLS": 10_000, "5 KLS": 5_000}.get(weight, 0)
    if existing and chosen == "current" and weight is None and (existing["sacks"] or existing["kilos_milli"]):
        if qty != existing["qty"]:
            raise InputError("Choose a product or Other product to recalculate the weight for this older sale.")
        sacks, kilos = existing["sacks"], existing["kilos_milli"]
    if not priced:
        unit_price, discount, total = None, 0, 0
    elif keep_product and unit_price is None:
        if qty != existing["qty"]:
            raise InputError("Choose a product or Other product to reprice this older sale.")
        discount, total = existing["discount_cents"], existing["total_cents"]
    else:
        discount = numeric_field(data, "discount_cents", "discount per item", 2, default=0)
        if discount > unit_price:
            raise InputError("The discount per item cannot exceed the unit price.")
        total = (units * (unit_price - discount) + 500) // 1000 if by_weight else units * (unit_price - discount)
        if total > 99_999_999_999:
            raise InputError("The sale total cannot exceed ₱999,999,999.99.")
    if existing:
        total -= existing["refund_credit_cents"] + existing["prepaid_cents"]
    deposit = numeric_field(data, "deposit_cents", "partial payment", 2, default=0) if purpose == "RESERVE" else 0
    if purpose == "RESERVE" and deposit > total:
        raise InputError("The partial payment cannot exceed the reservation total.")
    return {"business_date": existing["business_date"] if existing else date.today().isoformat(),
            "product": name, "product_id": product_id, "weight_class": weight, "qty": qty, "sacks": sacks, "kilos_milli": kilos,
            "purpose": purpose, "box_product_id": target_id, "box_kilos_milli": box_milli,
            "deposit_cents": deposit,
            "unit_price_cents": unit_price, "discount_cents": discount, "total_cents": total,
            "comment": text_field(data, "comment", "comment", 1000, required=False)}


def returned_quantity(data, weight_class):
    basis = data.get("basis")
    pack_kg = PACK_KG.get(weight_class)
    weighed = weight_class == "KLS"
    if basis not in ("items", "kg") or (basis == "kg" and not (weighed or pack_kg)) or (weighed and basis != "kg"):
        raise InputError("Choose a return unit that matches the returned product.")
    units = numeric_field(data, "quantity", "returned kilograms" if basis == "kg" else "returned items",
                          3 if basis == "kg" else 0, positive=True)
    if basis == "items":
        units *= 1000
    missing = numeric_field(data, "missing_kilos", "missing kilograms", 3, default=0)
    if missing and (basis != "items" or pack_kg not in (25, 50) or missing >= pack_kg * 1000):
        raise InputError("Missing weight must be less than one 25 kg or 50 kg bag.")
    valued = (units * pack_kg if basis == "items" and pack_kg else units) - missing
    bag_milli = (pack_kg or 0) * 1000
    restock_items = units // 1000 if basis == "items" else (
        (valued + bag_milli - 1) // bag_milli if bag_milli else 0
    )
    coverage = restock_items * bag_milli if basis == "kg" and bag_milli else valued + missing
    return {"basis": basis, "quantity_milli": units, "coverage": coverage, "valued_coverage": valued,
            "missing_kilos_milli": missing, "restock_items": restock_items}


def standalone_refund(connection, data):
    selected = text_field(data, "return_product", "the returned product", 36)
    product = get_product(connection, selected) if selected != "other" else None
    if selected != "other" and not product:
        raise InputError("Choose a current product from the register.")
    source = {"product_id": product["id"] if product else None, "weight_class": product["weight_class"] if product else None,
              "product": product["name"] if product else text_field(data, "return_name", "product name", 140)}
    details = returned_quantity(data, source["weight_class"])
    credit = numeric_field(data, "refund_amount", "return value", 2, positive=True)
    replacement = None
    if data.get("method") == "exchange":
        if not data.get("product_selection") or data["product_selection"] in ("current", "other"):
            raise InputError("Choose a registered replacement product.")
        replacement = sale_fields(connection, {"product_selection": data["product_selection"],
                                               "qty": data.get("replacement_qty"),
                                               "discount_cents": data.get("replacement_discount")}, None, False)
    elif data.get("method") != "cash":
        raise InputError("Choose a cash refund or an exchange.")
    subtotal = replacement["total_cents"] if replacement else 0
    gross = subtotal
    if replacement and replacement["discount_cents"]:
        milli = round(replacement["qty"] * 1000)
        gross = (milli * replacement["unit_price_cents"] + 500) // 1000
    field, units = None, 0
    if product and product["stock"] is not None:
        field, units = "stock", details["restock_items"]
    elif product and product["loose_stock_milli"] is not None:
        field, units = "loose_stock_milli", details["quantity_milli"]
    if replacement:
        replacement_product = get_product(connection, replacement["product_id"])
        stock_field = "loose_stock_milli" if replacement["weight_class"] == "KLS" else "stock"
        available = replacement_product[stock_field]
        if available is not None:
            if source["product_id"] == replacement["product_id"] and field == stock_field:
                available += units
            requested = round(replacement["qty"] * 1000) if stock_field == "loose_stock_milli" else replacement["qty"]
            if requested > available:
                raise InputError("The replacement quantity exceeds the available stock.")
    return source, {
        **details, "source": source, "restock_field": field, "restock_units": units,
        "credit_cents": credit, "cash_cents": max(0, credit - subtotal),
        "replacement_cents": subtotal, "charge_cents": max(0, subtotal - credit),
        "replacement_discount_total_cents": gross - subtotal,
    }, replacement


def remove_deposit_refund(connection, refund_id):
    deleted = datetime.now().astimezone().isoformat()
    connection.execute("UPDATE refunds SET deleted_at = ? WHERE id = ? AND basis = 'deposit' AND deleted_at IS NULL",
                       (deleted, refund_id))
    connection.execute("UPDATE expenses SET deleted_at = ?, revision = revision + 1 "
                       "WHERE id = ? AND category = 'reservation_refund' AND deleted_at IS NULL", (deleted, refund_id))


def undo_refund_stock(connection, refund):
    product_id = refund["return_product_id"]
    field, units = refund["restock_field"], refund["restock_units"]
    if units is None and refund["basis"] != "deposit":
        # Older refunds stored the return's stock movement in the product history.
        original = connection.execute("SELECT product_id, weight_class FROM sales WHERE id = ?",
                                      (refund["sale_id"],)).fetchone()
        product_id = original["product_id"] if original else json.loads(refund["request_json"]).get("return_product")
        product = get_product(connection, product_id)
        if not product:
            return
        candidates = connection.execute("""
            SELECT action, before_json, after_json FROM product_history
            WHERE product_id = ? AND action IN ('Item returned', 'Kilograms returned', 'Loose rice returned')
            AND julianday(recorded_at) <= julianday(?) AND julianday(recorded_at) >= julianday(?, '-2 seconds')
            ORDER BY id DESC
        """, (product_id, refund["created_at"], refund["created_at"])).fetchall()
        movements = set()
        for event in candidates:
            before, after = json.loads(event["before_json"]), json.loads(event["after_json"])
            affected = {"Item returned": "stock", "Kilograms returned": "loose_stock_milli",
                        "Loose rice returned": "returned_kilos_milli"}[event["action"]]
            movements.add((affected, after[affected] - (before.get(affected) or 0)))
        if len(movements) > 1:
            raise InputError("This older refund shares a stock timestamp with another return. Its stock movement needs review.")
        if movements:
            field, units = movements.pop()
    if units:
        product = get_product(connection, product_id)
        if product and product[field] is not None:
            adjust_stock(connection, product, -units, "Refund deleted", field)


def record_fields(connection, kind, data, existing=None, editing=False):
    if kind == "sales":
        return sale_fields(connection, data, existing, editing)
    if kind == "products":
        weight = data.get("weight_class")
        if weight not in WEIGHT_CLASSES:
            raise InputError("Choose a weight class.")
        return {"name": text_field(data, "name", "product name", 140), "weight_class": weight,
                "price_cents": numeric_field(data, "price_cents", "price", 2),
                "stock": None if weight == "KLS" else numeric_field(data, "stock", "stock", 0)}
    business_date = business_date_field(data)
    if kind == "expenses":
        return {"business_date": business_date,
                "description": text_field(data, "description", "description", 200),
                "category": existing["category"] if existing else "",
                "amount_cents": numeric_field(data, "amount_cents", "amount", 2, positive=True)}
    return service_fields(connection, data, existing, business_date)


def service_fields(connection, data, existing, business_date):
    if existing and not existing["invoice"]:
        reference = (text_field(data, "reference_no", "reference number", 140)
                     if "reference_no" in data else existing["reference_no"])
        return {"business_date": business_date,
                "reference_no": reference,
                "customer": existing["customer"] if reference else text_field(data, "customer", "reference number", 140),
                "comment": text_field(data, "comment", "comment", 1000, required=False),
                "kilos_milli": numeric_field(data, "kilos_milli", "kilograms milled", 3, positive=True),
                "fee_cents": numeric_field(data, "fee_cents", "service fee", 2)}
    previous = json.loads(existing["invoice"]) if existing else None
    entry = parse_service(data, previous)
    catalog = get_catalog(connection)
    if data.get("catalog_version") != catalog["version"]:
        raise InputError("Milling rates changed. Reopen the form to use the latest settings.")
    if previous:
        catalog = invoice_catalog(catalog, previous)
    invoice = make_invoice(entry, catalog)
    return {"business_date": business_date, "customer": entry["customer"], "reference_no": entry.get("reference_no"),
            "comment": entry["comment"],
            "kilos_milli": invoice["kilos"], "fee_cents": invoice["total"], "invoice": json.dumps(invoice)}


def create_app(database=None, *, allow_local_com=False):
    app = Flask(__name__)
    hosts = ["127.0.0.1", "localhost", LOCAL_HOST, SHORT_HOST]
    if allow_local_com:
        hosts.append(LOCAL_COM_HOST)
    app.config.update(TRUSTED_HOSTS=hosts, MAX_CONTENT_LENGTH=16_384)
    db_file = Path(database or ROOT / "data" / "rice-ledger.sqlite3")
    db_file.parent.mkdir(parents=True, exist_ok=True)
    excel_lock = Lock()

    @contextmanager
    def db():
        connection = sqlite3.connect(db_file, timeout=10)
        connection.row_factory = sqlite3.Row
        try:
            with connection:
                yield connection
        finally:
            connection.close()

    with db() as connection:
        connection.execute("PRAGMA journal_mode=WAL")
        connection.executescript(SCHEMA + EXPORT_SCHEMA + DOCUMENT_SCHEMA)
        connection.execute("BEGIN IMMEDIATE")
        migrate(connection)

    @app.after_request
    def response_headers(response):
        response.headers["Cache-Control"] = "no-store"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; "
            # The Codex annotation pointer uses an injected stylesheet. Allow this exact version.
            "style-src-elem 'self' 'sha256-62lPaUtpvg47KrxPOXYc0Ki8fkE6PNsbY5I9DpyEwZ4='"
        )
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    @app.before_request
    def local_writes():
        if request.method == "POST":
            origin = request.headers.get("Origin")
            if origin and origin != request.host_url.rstrip("/"):
                return jsonify(error="Open this website directly on this computer."), 403
            if not request.is_json or not isinstance(request.get_json(silent=True), dict):
                return jsonify(error="Send a JSON object."), 400
        return None

    @app.errorhandler(InputError)
    def invalid_input(exc):
        return jsonify(error=str(exc)), 400

    @app.get("/")
    def index():
        return render_template("index.html")

    @app.get("/api/records")
    def records():
        with db() as connection:
            data = {kind: [record_dict(row) for row in connection.execute(
                "SELECT item.*, export.state AS export_state, export.path AS export_path, "
                "export.row_number AS export_row, export.record_revision AS export_revision "
                f"FROM {kind} AS item LEFT JOIN excel_exports AS export "
                "ON export.kind = ? AND export.record_id = item.id WHERE item.deleted_at IS NULL " + ORDER, (kind,))]
                for kind in ("sales", "expenses", "cono")}
            registered = {row["product_id"]: row["registered_at"] for row in connection.execute(
                "SELECT product_id, MIN(recorded_at) AS registered_at FROM product_history "
                "WHERE action = 'Registered' GROUP BY product_id")}
            history = [dict(row) for row in connection.execute(
                "SELECT id, section, action, name, recorded_at FROM record_history ORDER BY julianday(recorded_at) DESC, id DESC")]
            refunds = [dict(row) for row in connection.execute(
                "SELECT id, sales_id, business_date, product, basis, quantity_milli, missing_kilos_milli, "
                "credit_cents, cash_cents, replacement_id, EXISTS (SELECT 1 FROM excel_exports AS e "
                "WHERE e.record_id = refunds.id AND e.kind IN ('expenses', 'sales')) AS in_workbook "
                "FROM refunds WHERE deleted_at IS NULL" + ORDER)]
            documents = [dict(row) for row in connection.execute(
                "SELECT id, kind, business_date, created_at, json_extract(payload, '$.total') AS total "
                f"FROM print_documents WHERE {ACTIVE_DOCUMENT}" + ORDER)]
            pending_export_resets = [dict(row) for row in connection.execute(
                "SELECT DISTINCT path, business_date FROM excel_exports WHERE state = 'resetting'")]
            return jsonify(today=date.today().isoformat(), **data, catalog=get_catalog(connection), history=history,
                           pending_export_resets=pending_export_resets,
                           refunds=refunds, documents=documents, products=[
                               {**dict(row), "registered_at": registered.get(row["id"])}
                               for row in connection.execute("SELECT * FROM products ORDER BY name COLLATE NOCASE, weight_class")])

    @app.get("/api/history/<int:event_id>")
    def read_history(event_id):
        with db() as connection:
            row = connection.execute("SELECT * FROM record_history WHERE id = ?", (event_id,)).fetchone()
        if not row:
            abort(404)
        return jsonify(event=history_details(row))

    @app.post("/api/history/<int:event_id>/remove")
    def remove_history(event_id):
        with db() as connection:
            connection.execute("DELETE FROM record_history WHERE id = ?", (event_id,))
        return jsonify(removed=True)

    def render_print(template, doc, payload):
        created = datetime.fromisoformat(doc["created_at"]) if doc["created_at"] else None
        return render_template(template, document=doc, payload=payload,
                               money=lambda cents: f"{cents / 100:,.2f}",
                               qty=lambda value: f"{value:,.3f}".rstrip("0").rstrip("."),
                               display_date=date.fromisoformat(doc["business_date"]).strftime("%m/%d/%Y"),
                               display_time=created.strftime("%I:%M %p") if created else "",
                               reference=doc["id"][:8].upper() if doc["id"] else "")

    @app.post("/api/prints/report/preview")
    def report_preview():
        with db() as connection:
            connection.execute("BEGIN")
            day, payload = preview_report(connection, request.get_json())
        doc = {"kind": "report", "business_date": day, "created_at": None, "id": None}
        return jsonify(receipt=render_print("daily-receipt.html", doc, payload), version=report_version(payload))

    @app.post("/api/prints/<kind>")
    def create_print(kind):
        if kind not in ("remit", "report"):
            abort(404)
        with db() as connection:
            connection.execute("BEGIN IMMEDIATE")
            record_id, created = save_document(connection, kind, request.get_json())
            doc = connection.execute("SELECT * FROM print_documents WHERE id = ?", (record_id,)).fetchone()
        result = {"id": record_id}
        if kind == "report":
            result["receipt"] = render_print("daily-receipt.html", doc, json.loads(doc["payload"]))
        return jsonify(result), 201 if created else 200

    @app.get("/print/rice-count")
    def print_rice_count():
        with db() as connection:
            payload = {"rice_count": rice_count(connection)}
        doc = {"kind": "rice-count", "business_date": date.today().isoformat(),
               "created_at": datetime.now().astimezone().isoformat(), "id": None}
        return render_print("daily-print.html", doc, payload)

    @app.get("/print/<uuid:document_id>")
    def print_document(document_id):
        with db() as connection:
            doc = connection.execute(f"SELECT * FROM print_documents WHERE id = ? AND {ACTIVE_DOCUMENT}",
                                     (str(document_id),)).fetchone()
        if not doc:
            abort(404)
        return render_print("daily-print.html", doc, json.loads(doc["payload"]))

    def remit_expense(connection, remit_id):
        record = connection.execute(
            "SELECT item.*, doc.payload FROM expenses AS item JOIN print_documents AS doc ON doc.id = item.id "
            "WHERE item.id = ? AND item.category = 'remit' AND item.deleted_at IS NULL", (remit_id,)
        ).fetchone()
        if not record:
            abort(404)
        return record

    @app.get("/api/remits/<uuid:remit_id>")
    def remit_details(remit_id):
        with db() as connection:
            record = remit_expense(connection, str(remit_id))
        return jsonify(expense={key: record[key] for key in ("description", "business_date", "revision")},
                       cash=json.loads(record["payload"])["cash"])

    @app.post("/api/remits/<uuid:remit_id>")
    def edit_remit(remit_id):
        data = request.get_json()
        payload = cash_snapshot(data.get("counts"))
        if not payload["total"]:
            raise InputError("A remit must have a positive amount.")
        day = business_date_field(data)
        description = text_field(data, "description", "description", 200)
        payload["description"] = description
        with db() as connection:
            connection.execute("BEGIN IMMEDIATE")
            record = remit_expense(connection, str(remit_id))
            if type(data.get("revision")) is not int or record["revision"] != data["revision"]:
                raise InputError("This remit was changed. Reopen it before editing.")
            connection.execute("UPDATE expenses SET business_date = ?, description = ?, amount_cents = ?, revision = revision + 1 "
                               "WHERE id = ?", (day, description, payload["total"], str(remit_id)))
            connection.execute("UPDATE print_documents SET business_date = ?, payload = ? WHERE id = ?",
                               (day, json.dumps(payload), str(remit_id)))
        return jsonify(id=str(remit_id))

    @app.get("/api/sales/by-number/<number>")
    def sale_by_number(number):
        if len(number) != 9 or not number.isascii() or not number.isdecimal():
            raise InputError("Enter the nine-digit Sales ID printed on the receipt.")
        with db() as connection:
            record = connection.execute(
                "SELECT * FROM sales WHERE deleted_at IS NULL AND "
                "(sales_id = ? OR id = (SELECT sale_id FROM refunds WHERE sales_id = ? AND deleted_at IS NULL))",
                (number, number)
            ).fetchone()
            if record and record["reservation_state"] == "completed":
                record = connection.execute("SELECT * FROM sales WHERE id = ? AND deleted_at IS NULL",
                                            (record["resolution_id"],)).fetchone()
        if not record:
            return jsonify(error="No sale was found for that Sales ID."), 404
        if record["purpose"] != "SALES":
            raise InputError("This ID belongs to a stock movement or an uncompleted reservation.")
        return jsonify(record=record_dict(record))

    @app.get("/sales-invoice/<uuid:sale_key>")
    def sale_invoice(sale_key):
        with db() as connection:
            record = connection.execute(
                "SELECT sales.*, EXISTS (SELECT 1 FROM refunds WHERE id = sales.resolution_id "
                "AND basis = 'deposit' AND deleted_at IS NULL) AS deposit_refunded "
                "FROM sales WHERE id = ? AND deleted_at IS NULL AND purpose IN ('SALES', 'RESERVE')",
                (str(sale_key),)
            ).fetchone()
        if not record:
            abort(404)
        return render_template("sales-invoice.html", sale=record, refund=None,
                               invoice_date=date.fromisoformat(record["business_date"]),
                               money=lambda cents: f"{cents / 100:,.2f}",
                               qty=lambda value: f"{value:,.3f}".rstrip("0").rstrip("."))

    @app.get("/refund-receipt/<uuid:refund_key>")
    def refund_receipt(refund_key):
        with db() as connection:
            record = connection.execute(
                "SELECT r.*, s.sales_id AS original_number, replacement.product AS replacement_product, "
                "replacement.qty AS replacement_qty, replacement.total_cents AS exchange_charge "
                "FROM refunds AS r LEFT JOIN sales AS s ON s.id = r.sale_id "
                "LEFT JOIN sales AS replacement ON replacement.id = r.replacement_id "
                "WHERE r.id = ? AND r.deleted_at IS NULL", (str(refund_key),)
            ).fetchone()
        if not record:
            abort(404)
        return render_template("sales-invoice.html", sale=None, refund=record,
                               invoice_date=date.fromisoformat(record["business_date"]),
                               money=lambda cents: f"{cents / 100:,.2f}",
                               qty=lambda value: f"{value:,.3f}".rstrip("0").rstrip("."))

    @app.post("/api/reservations/<uuid:reserve_key>/<action>")
    def resolve_reservation(reserve_key, action):
        if action not in ("complete", "cancel", "reinstate"):
            abort(404)
        data = request.get_json()
        if action == "reinstate":
            return reinstate_reservation(str(reserve_key), data)
        resolution_id = entry_id(data)
        status = "completed" if action == "complete" else "canceled"
        with excel_lock, db() as connection:
            connection.execute("BEGIN IMMEDIATE")
            held = connection.execute("SELECT * FROM sales WHERE id = ? AND purpose = 'RESERVE' AND deleted_at IS NULL",
                                      (str(reserve_key),)).fetchone()
            if not held:
                abort(404)
            if held["reservation_state"] == status and held["resolution_id"] == resolution_id:
                return jsonify(id=resolution_id)
            if held["reservation_state"] != "active" or type(data.get("revision")) is not int or data["revision"] != held["revision"]:
                raise InputError("This reservation changed. Reopen it before continuing.")
            today = date.today().isoformat()
            created = datetime.now().astimezone().isoformat(timespec="microseconds")
            deposit = held["deposit_cents"]
            if action == "complete":
                sale = {key: held[key] for key in ("qty", "product", "product_id", "weight_class", "sacks",
                                                   "kilos_milli", "unit_price_cents", "discount_cents", "comment", "stock_units")}
                sale.update(id=resolution_id, sales_id=next_sales_id(connection, today), business_date=today,
                            created_at=created, total_cents=held["total_cents"] - deposit, prepaid_cents=deposit,
                            reservation_id=held["id"], purpose="SALES")
                insert_record(connection, "sales", sale)
                product = get_product(connection, held["product_id"])
                if product:
                    log_product_change(connection, "Reservation completed", before=product, after=product,
                                       sold_quantity=held["qty"])
            else:
                update_sale_stock(connection, None, held, "Reservation canceled")
                if deposit:
                    insert_record(connection, "expenses", dict(id=resolution_id, business_date=today, created_at=created,
                        description=f'Reservation deposit refund · {held["product"]}', category="reservation_refund", amount_cents=deposit))
                    insert_record(connection, "refunds", dict(id=resolution_id, sales_id=next_sales_id(connection, today),
                        sale_id=held["id"], business_date=today, created_at=created, product=held["product"],
                        basis="deposit", quantity_milli=0, coverage=0, credit_cents=deposit, cash_cents=deposit,
                        request_json=json.dumps(data, sort_keys=True)))
            connection.execute("UPDATE sales SET reservation_state = ?, resolution_id = ?, stock_units = 0, "
                               "revision = revision + 1 WHERE id = ?", (status, resolution_id, str(reserve_key)))
        return jsonify(id=resolution_id), 201

    def reinstate_reservation(reserve_id, data):
        """Undo a cancel: the rice is held again, the deposit refund goes away, and the report counts it again."""
        with excel_lock, db() as connection:
            connection.execute("BEGIN IMMEDIATE")
            held = connection.execute("SELECT * FROM sales WHERE id = ? AND purpose = 'RESERVE' AND deleted_at IS NULL",
                                      (reserve_id,)).fetchone()
            if not held:
                abort(404)
            if held["reservation_state"] != "canceled" or type(data.get("revision")) is not int or data["revision"] != held["revision"]:
                raise InputError("This reservation changed. Reopen it before continuing.")
            units = update_sale_stock(connection, dict(held), None, "Reservation reinstated")
            remove_deposit_refund(connection, held["resolution_id"])
            connection.execute("UPDATE sales SET reservation_state = 'active', resolution_id = NULL, stock_units = ?, "
                               "revision = revision + 1 WHERE id = ?", (units, reserve_id))
        return jsonify(id=reserve_id)

    @app.post("/api/refunds/<action>")
    def refund_sale(action):
        if action not in ("quote", "save"):
            abort(404)
        data = request.get_json()
        record_id = entry_id(data)
        with excel_lock, db() as connection:
            connection.execute("BEGIN IMMEDIATE")
            if action == "save":
                request_json = json.dumps(data, sort_keys=True)
                existing = connection.execute("SELECT request_json, deleted_at FROM refunds WHERE id = ?", (record_id,)).fetchone()
                if existing:
                    if existing["deleted_at"]:
                        raise InputError("This refund was deleted. Open a new refund to continue.")
                    if existing["request_json"] != request_json:
                        raise InputError("This refund was already saved with different values.")
                    return jsonify(id=record_id)
            if data.get("business_date") != date.today().isoformat():
                raise InputError("The business date changed. Reopen the refund.")
            original, details, replacement = standalone_refund(connection, data)
            if action == "quote":
                return jsonify(quote=details)
            if data.get("quote") != details:
                raise InputError("The return or replacement changed. Preview it again before saving.")
            if details["restock_units"]:
                product = get_product(connection, original["product_id"])
                field = details["restock_field"]
                adjust_stock(connection, product, details["restock_units"],
                             "Item returned" if field == "stock" else "Kilograms returned", field)
            created = datetime.now().astimezone().isoformat(timespec="microseconds")
            refund_number = next_sales_id(connection, data["business_date"])
            if replacement:
                replacement.update(id=record_id, sales_id=next_sales_id(connection, data["business_date"]),
                                   created_at=created, total_cents=details["charge_cents"],
                                   refund_credit_cents=details["replacement_cents"] - details["charge_cents"])
                replacement["stock_units"] = update_sale_stock(connection, replacement, None, "Exchange sale recorded")
                insert_record(connection, "sales", replacement)
            if details["cash_cents"]:
                insert_record(connection, "expenses", dict(
                    id=record_id, business_date=data["business_date"], created_at=created,
                    description=f'Refund · {original["product"]}', category="refund", amount_cents=details["cash_cents"],
                ))
            insert_record(connection, "refunds", dict(
                id=record_id, sales_id=refund_number, replacement_id=record_id if replacement else None,
                business_date=data["business_date"], created_at=created, product=original["product"],
                basis=details["basis"], quantity_milli=details["quantity_milli"], coverage=details["coverage"],
                valued_coverage=details["valued_coverage"], missing_kilos_milli=details["missing_kilos_milli"],
                credit_cents=details["credit_cents"], cash_cents=details["cash_cents"], request_json=request_json,
                return_product_id=original["product_id"], return_weight_class=original["weight_class"],
                restock_field=details["restock_field"], restock_units=details["restock_units"],
            ))
        return jsonify(id=record_id), 201

    @app.post("/api/refunds/<uuid:refund_id>/remove")
    def remove_refund(refund_id):
        record_id = str(refund_id)
        with excel_lock, db() as connection:
            connection.execute("BEGIN IMMEDIATE")
            refund = connection.execute("SELECT * FROM refunds WHERE id = ?", (record_id,)).fetchone()
            if not refund:
                abort(404)
            if refund["deleted_at"]:
                return jsonify(removed=True)
            replacement_id = refund["replacement_id"]
            if replacement_id:
                if connection.execute("SELECT 1 FROM refunds WHERE sale_id = ? AND deleted_at IS NULL",
                                      (replacement_id,)).fetchone():
                    raise InputError("Delete the later refund for this replacement first.")
                replacement = connection.execute("SELECT * FROM sales WHERE id = ? AND deleted_at IS NULL",
                                                 (replacement_id,)).fetchone()
                if replacement:
                    update_sale_stock(connection, None, replacement, "Exchange deleted")
            undo_refund_stock(connection, refund)
            deleted = datetime.now().astimezone().isoformat()
            connection.execute("UPDATE refunds SET deleted_at = ? WHERE id = ?", (deleted, record_id))
            connection.execute("UPDATE sales SET deleted_at = ?, revision = revision + 1 "
                               "WHERE id = ? AND deleted_at IS NULL", (deleted, replacement_id))
            connection.execute("UPDATE expenses SET deleted_at = ?, revision = revision + 1 "
                               "WHERE id = ? AND category IN ('refund', 'reservation_refund') AND deleted_at IS NULL",
                               (deleted, record_id))
        return jsonify(removed=True)

    @app.post("/api/records/<kind>")
    def add_record(kind):
        if kind not in RECORD_TYPES:
            return jsonify(error="Unknown record type."), 404
        data = request.get_json()
        record_id = entry_id(data)
        try:
            with db() as connection:
                connection.execute("BEGIN IMMEDIATE")
                existing = connection.execute(f"SELECT * FROM {kind} WHERE id = ?", (record_id,)).fetchone()
                if existing:
                    record = record_dict(existing)
                    if record.get("deleted_at"):
                        return jsonify(error="This record was removed. Open a new form to start over."), 409
                    if kind == "cono":
                        matches = record["invoice"] and record["invoice"]["entry"] == parse_service(data, record["invoice"])
                    else:
                        values = record_fields(connection, kind, data, existing)
                        matches = all(record[key] == value for key, value in values.items())
                    if not matches:
                        return jsonify(error="This entry was already saved with different values."), 409
                    return jsonify(record=record)

                values = {"id": record_id, **record_fields(connection, kind, data)}
                if kind == "sales":
                    purpose = values["purpose"]
                    label = {"SALES": "Sale recorded", "RESERVE": "Reservation held"}.get(purpose, f"{purpose} recorded")
                    values["stock_units"] = update_sale_stock(connection, values, None, label)
                    apply_box_transfer(connection, values, None)
                    values["sales_id"] = next_sales_id(connection, values["business_date"])
                    if purpose == "RESERVE":
                        values["reservation_state"] = "active"
                if kind != "products":
                    values["created_at"] = datetime.now().astimezone().isoformat(timespec="microseconds")
                insert_record(connection, kind, values)
                record = record_dict(connection.execute(f"SELECT * FROM {kind} WHERE id = ?", (record_id,)).fetchone())
                if kind == "products":
                    log_product_change(connection, "Registered", after=record)
            return jsonify(record=record), 201
        except sqlite3.IntegrityError:
            if kind != "products":
                raise
            return jsonify(error="That product and weight class are already in the register."), 409

    @app.post("/api/products")
    def add_product():
        return add_record("products")

    @app.post("/api/records/<kind>/<record_id>/<action>")
    def change_record(kind, record_id, action):
        if kind not in RECORD_TYPES or action not in ({"edit", "remove", "add-stock", "deduct-stock"}
                                                    if kind == "products" else {"edit", "remove"}):
            return jsonify(error="Unknown record action."), 404
        data = {**request.get_json(), "id": record_id}
        try:
            with excel_lock, db() as connection:
                connection.execute("BEGIN IMMEDIATE")
                existing = connection.execute(f"SELECT * FROM {kind} WHERE id = ?", (record_id,)).fetchone()
                if existing is None or dict(existing).get("deleted_at"):
                    return jsonify(error="This record is no longer in the register."), 404
                if type(data.get("revision")) is not int or data["revision"] != existing["revision"]:
                    return jsonify(error="This record changed. Reload the register and reopen the form."), 409
                if kind == "expenses" and (existing["category"] in ("refund", "reservation_refund")
                                            or (existing["category"] == "remit" and action == "edit")):
                    raise InputError("Edit remits in the remit editor. Delete refunds from the Sales register.")
                if action == "remove" and kind == "sales" and existing["reservation_state"] == "canceled":
                    # A canceled reservation already gave its rice back; removing it also drops its deposit refund,
                    # so neither shows on the Daily Report.
                    remove_deposit_refund(connection, existing["resolution_id"])
                    connection.execute("UPDATE sales SET deleted_at = ?, revision = revision + 1 WHERE id = ?",
                                       (datetime.now().astimezone().isoformat(), record_id))
                    return jsonify(removed=True)
                if action in ("add-stock", "deduct-stock"):
                    loose = existing["weight_class"] == "KLS"
                    amount = numeric_field(data, "quantity", "stock quantity", 3 if loose else 0, positive=True)
                    add = action == "add-stock"
                    adjust_stock(connection, existing, amount if add else -amount,
                                 "Stock added" if add else "Stock deducted", "loose_stock_milli" if loose else "stock")
                    return jsonify(record=dict(get_product(connection, record_id)))
                linked_refund = kind == "sales" and connection.execute(
                    "SELECT 1 FROM refunds WHERE (sale_id = ? OR replacement_id = ?) AND deleted_at IS NULL LIMIT 1",
                    (record_id, record_id)
                ).fetchone()
                linked_reservation = kind == "sales" and (
                    existing["reservation_id"] or existing["reservation_state"] in ("completed", "canceled")
                )
                if action == "remove":
                    if kind == "sales" and (existing["purpose"] == "RESERVE" or linked_reservation):
                        raise InputError("Use Cancel to release an active reservation.")
                    if linked_refund:
                        raise InputError("This sale has a linked refund or exchange and cannot be removed.")
                    if kind == "products":
                        if has_box_transfer(connection, record_id) or has_reservation(connection, record_id):
                            raise InputError("This product is linked to a BOX transfer or active reservation.")
                        log_product_change(connection, "Removed", before=existing)
                        connection.execute("UPDATE sales SET stock_units = 0 WHERE product_id = ? AND stock_units > 0",
                                           (record_id,))
                        connection.execute("DELETE FROM products WHERE id = ?", (record_id,))
                    else:
                        if kind == "sales":
                            update_sale_stock(connection, None, existing, "Sale removed")
                            apply_box_transfer(connection, None, existing)
                        connection.execute(f"UPDATE {kind} SET deleted_at = ?, revision = revision + 1 WHERE id = ?",
                                           (datetime.now().astimezone().isoformat(), record_id))
                    return jsonify(removed=True)

                values = record_fields(connection, kind, data, existing, editing=True)
                if (linked_refund or linked_reservation) and any(
                    existing[key] != value for key, value in values.items() if key != "comment"
                ):
                    raise InputError("This transaction has a linked refund, exchange, or reservation. You can still edit its comment.")
                if kind == "sales":
                    label = {"SALES": "Sale edited", "RESERVE": "Reservation edited"}.get(
                        values["purpose"], f'{values["purpose"]} edited')
                    values["stock_units"] = existing["stock_units"] if linked_reservation else update_sale_stock(
                        connection, values, existing, label
                    )
                    apply_box_transfer(connection, values, existing)
                if kind == "products" and existing["weight_class"] != values["weight_class"]:
                    if (existing["loose_stock_milli"] is not None or has_box_transfer(connection, record_id)
                            or has_reservation(connection, record_id)):
                        raise InputError("A product tied to loose stock, a BOX transfer, or a reservation must keep its weight class.")
                if kind == "products" and existing["stock"] is not None and values["stock"] is None:
                    connection.execute("UPDATE sales SET stock_units = 0 WHERE product_id = ? AND stock_units > 0",
                                       (record_id,))
                changed = {key for key, value in values.items() if existing[key] != value}
                if changed:
                    changes = ", ".join(f"{key} = ?" for key in values)
                    connection.execute(f"UPDATE {kind} SET {changes}, revision = revision + 1 WHERE id = ?",
                                       (*values.values(), record_id))
                record = record_dict(connection.execute(f"SELECT * FROM {kind} WHERE id = ?", (record_id,)).fetchone())
                if kind == "products" and changed:
                    added_stock = (changed == {"stock"} and existing["stock"] is not None
                                   and record["stock"] is not None and record["stock"] > existing["stock"])
                    action = "Stock added" if added_stock else "Edited"
                    log_product_change(connection, action, before=existing, after=record)
            return jsonify(record=record)
        except sqlite3.IntegrityError:
            if kind != "products":
                raise
            return jsonify(error="That product and weight class are already in the register."), 409

    @app.post("/api/milling/catalog")
    def save_catalog():
        data = request.get_json()
        with db() as connection:
            connection.execute("BEGIN IMMEDIATE")
            version = get_catalog(connection)["version"]
            if data.get("version") != version:
                return jsonify(error="Rates changed since this form was opened. Reload the latest settings."), 409
            catalog = parse_catalog(data, version + 1)
            connection.execute("INSERT INTO settings VALUES ('milling_catalog', ?) "
                               "ON CONFLICT(key) DO UPDATE SET value = excluded.value", (json.dumps(catalog),))
        return jsonify(catalog=catalog)

    @app.post("/api/milling/quote")
    def milling_quote():
        data = request.get_json()
        record_id = entry_id(data)
        with db() as connection:
            catalog = get_catalog(connection)
            row = connection.execute("SELECT invoice FROM cono WHERE id = ? AND deleted_at IS NULL", (record_id,)).fetchone()
        if data.get("catalog_version") != catalog["version"]:
            return jsonify(error="Milling rates changed. Reopen the form to use the current rates."), 409
        previous = json.loads(row["invoice"]) if row and row["invoice"] else None
        if previous:
            catalog = invoice_catalog(catalog, previous)
        invoice = make_invoice(parse_service(data, previous), catalog)
        return jsonify(invoice=invoice, receipt=render_receipt("receipt.html", invoice, record_id))

    def render_receipt(template, invoice, record_id):
        return render_template(template, invoice=invoice,
                               peso=lambda cents: f"{cents / 100:,.2f}",
                               kilos=lambda milli: f"{milli / 1000:,.3f}".rstrip("0").rstrip("."),
                               reference=invoice["entry"].get("reference_no") or record_id[:8].upper(),
                               auto_print=request.args.get("print") == "1")

    @app.get("/invoice/<uuid:invoice_id>")
    def print_invoice(invoice_id):
        with db() as connection:
            row = connection.execute("SELECT invoice FROM cono WHERE id = ? AND deleted_at IS NULL", (str(invoice_id),)).fetchone()
        if not row or not row["invoice"]:
            abort(404)
        return render_receipt("invoice.html", json.loads(row["invoice"]), str(invoice_id))

    @app.get("/api/excel/workbooks")
    def workbooks():
        with excel_lock:
            try:
                return jsonify(books=run_excel(list_workbooks), message=None)
            except ExcelError as exc:
                if str(exc) == BUSY_MESSAGE:
                    return jsonify(error=str(exc)), 503
                return jsonify(books=[], message=str(exc))

    @app.post("/api/excel/export")
    def export_workbook():
        data = request.get_json()
        path = text_field(data, "path", "workbook path", 2048)
        export_date = business_date_field(data)
        with excel_lock:
            try:
                return jsonify(run_excel(export_day, db, path, export_date))
            except ExcelError as exc:
                return jsonify(error=str(exc)), 503

    @app.post("/api/excel/mark-done")
    def mark_done():
        export_date = business_date_field(request.get_json())
        with excel_lock:
            return jsonify(marked=mark_day_done(db, export_date))

    @app.post("/api/excel/unmark-done")
    def unmark_done():
        export_date = business_date_field(request.get_json())
        with excel_lock:
            return jsonify(removed=unmark_day_done(db, export_date))

    @app.post("/api/excel/reset")
    def reset_workbook():
        data = request.get_json()
        path = text_field(data, "path", "workbook path", 2048)
        export_date = business_date_field(data)
        with excel_lock:
            if export_date != date.today().isoformat():
                with db() as connection:
                    if not reset_pending(connection, path, export_date):
                        raise InputError("Reset is available for today's export. Reopen the Excel dialog to refresh the date.")
            try:
                return jsonify(run_excel(reset_day, db, path, export_date))
            except ExcelError as exc:
                return jsonify(error=str(exc)), 409

    return app


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run MDR - RICE STORE on this computer.")
    parser.add_argument("--port", type=int, default=5081)
    parser.add_argument("--local-com", action="store_true", help=f"Allow {LOCAL_COM_HOST} with a local Hosts entry.")
    parser.add_argument("--restore-days", metavar="FOLDER", help="Rebuild the records from the daily files in a cloud backup folder.")
    args = parser.parse_args()
    if args.restore_days:
        target = Path(os.environ.get("RICE_LEDGER_DB") or ROOT / "data" / "rice-ledger.sqlite3")
        if target.exists():
            shutil.copyfile(target, target.with_name("rice-ledger-before-restore.sqlite3"))
            for extra in ("-wal", "-shm"):
                Path(f"{target}{extra}").unlink(missing_ok=True)
            target.unlink()
        create_app(str(target))  # builds the empty tables
        restored, problems = restore_days(args.restore_days, target)
        print(f"Restored {restored} rows.")
        for line in problems:
            print(f"  Problem: {line}")
        raise SystemExit(1 if problems else 0)
    if args.local_com:
        try:
            addresses = set(socket.gethostbyname_ex(LOCAL_COM_HOST)[2])
        except OSError:
            addresses = set()
        if addresses != {"127.0.0.1"}:
            parser.error(f"Map {LOCAL_COM_HOST} to 127.0.0.1 in the Windows Hosts file before using --local-com.")
    hostname = LOCAL_COM_HOST if args.local_com else LOCAL_HOST
    print(f"Open http://{hostname}:{args.port}/ in Chrome or Edge.")
    print(f"If you ran 'Set up short address.bat', you can also open http://{SHORT_HOST}/")
    database = Path(os.environ.get("RICE_LEDGER_DB") or ROOT / "data" / "rice-ledger.sqlite3")
    Thread(target=backup_loop, args=(database,), daemon=True).start()
    create_app(os.environ.get("RICE_LEDGER_DB"), allow_local_com=args.local_com).run(
        host="127.0.0.1", port=args.port, debug=False)

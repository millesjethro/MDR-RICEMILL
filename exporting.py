import json

from excel_bridge import ExcelError, ExportSection, SheetFull, check_book, daily_sheet, export_values, open_excel, selected_book, workbook_key


EXPORT_SCHEMA = """
CREATE TABLE IF NOT EXISTS excel_exports (
    kind TEXT NOT NULL, record_id TEXT NOT NULL, path TEXT NOT NULL,
    row_number INTEGER NOT NULL, state TEXT NOT NULL,
    PRIMARY KEY (kind, record_id)
);
"""

EXCHANGE_RETURN = """, CASE WHEN item.weight_class IN ('25 KLS', '50 KLS') THEN (
    SELECT refund.coverage FROM refunds AS refund
    LEFT JOIN sales AS original ON original.id = refund.sale_id
    WHERE refund.replacement_id = item.id AND refund.deleted_at IS NULL
      AND COALESCE(refund.return_weight_class, original.weight_class) IN ('25 KLS', '50 KLS')
) END AS returned_sack_weight_milli"""


# A reservation is exported on the day it is made, with the amount paid so far and all of its rice (the rice is
# already the customer's). Completing it later creates a second "sale" row for the balance; that row is exported
# as money only. Cancelled reservations are not exported; if one was already sent, its revision change flags the
# Excel row for review. Older versions wrote the rice on the completion row, so a reservation whose completion
# row was already sent with rice is skipped to avoid counting that rice twice.
# Others (no price) is exported as rice out only: no amount, the rice, and its note.
SALE_ELIGIBLE = """
    item.workbook_path IS NULL AND item.excel_row IS NULL AND (
        item.purpose IN ('SALES', 'OTHERS')
        OR (item.purpose = 'RESERVE' AND item.reservation_state IN ('active', 'completed')
            AND NOT EXISTS (
                SELECT 1 FROM sales AS done WHERE done.reservation_id = item.id AND (
                    done.workbook_path IS NOT NULL OR done.excel_row IS NOT NULL
                    OR EXISTS (SELECT 1 FROM excel_exports AS sent WHERE sent.kind = 'sales' AND sent.record_id = done.id
                               AND (sent.written_json LIKE '%"U":%' OR sent.written_json LIKE '%"V":%'))
                )
            ))
    )"""


def eligible(kind):
    return {"sales": SALE_ELIGIBLE,
            "cono": "item.invoice IS NOT NULL", "expenses": "item.category NOT IN ('remit', 'reservation_refund')"}[kind]


def reset_pending(connection, path, day):
    rows = connection.execute("SELECT path FROM excel_exports WHERE state = 'resetting' AND business_date = ?", (day,))
    return any(workbook_key(row["path"]) == workbook_key(path) for row in rows)


def write_batch(applications, db, path, day, candidates, result):
    book, use_notes = selected_book(applications, path)
    if not book.Saved:
        # The export workbook is the only one open, so save the owner's own edits first and carry on.
        result["at"] = "saving your earlier changes"
        book.Save()
        if not book.Saved:
            raise ExcelError("Excel did not save the file. Close any open dialog or cell edit in Excel, then try again.")
        result["at"] = None
    sheet = daily_sheet(book, day)
    sections = {kind: ExportSection(sheet, kind, use_notes=use_notes)
                for kind in dict.fromkeys(item["kind"] for item in candidates)}
    pending = []
    try:
        for item in candidates:
            write_one(db, path, book, sections, item, pending, result)
    except Exception:
        # Keep what already went in: save those rows and mark them In Excel, then report the stop.
        stopped_at = result["at"]
        if pending:
            try:
                save_written(db, path, book, pending, result)
            except Exception:
                pass
        result["at"] = stopped_at
        raise
    save_written(db, path, book, pending, result)


def write_one(db, path, book, sections, item, pending, result):
    kind, record_id = item["kind"], item["id"]
    section = sections[kind]
    check_book(book, path)
    values, comment = export_values(kind, item)
    row = item["row_number"]
    try:
        if not row:
            row = section.next_row()
        elif item["state"] == "reserved" and row not in section.free_rows and section.row_is_blank(row):
            # Only reserved (never written) by an interrupted send: take a free row instead of blocking.
            row = section.next_row()
            with db() as connection:
                connection.execute("UPDATE excel_exports SET row_number = ?, path = ? WHERE kind = ? AND record_id = ?",
                                   (row, path, kind, record_id))
    except SheetFull:
        # No room left on this day sheet: "Full Excel Sheet". Later sends skip it; Undo save requeues it.
        with db() as connection:
            connection.execute(
                "INSERT INTO excel_exports (kind, record_id, path, row_number, state, record_revision, business_date, written_json) "
                "VALUES (?, ?, ?, 0, 'full', ?, ?, ?) ON CONFLICT(kind, record_id) DO UPDATE SET "
                "path = excluded.path, row_number = 0, state = 'full', record_revision = excluded.record_revision, "
                "business_date = COALESCE(excel_exports.business_date, excluded.business_date), "
                "written_json = excluded.written_json",
                (kind, record_id, path, item["revision"], item["business_date"], json.dumps([values, comment])),
            )
        result["full"] += 1
        return
    with db() as connection:
        connection.execute(
            "INSERT INTO excel_exports (kind, record_id, path, row_number, state, record_revision, business_date, written_json) "
            "VALUES (?, ?, ?, ?, 'reserved', ?, ?, ?) ON CONFLICT(kind, record_id) DO UPDATE SET "
            "business_date = COALESCE(excel_exports.business_date, excluded.business_date), "
            "written_json = COALESCE(excel_exports.written_json, excluded.written_json)",
            (kind, record_id, path, row, item["revision"], item["business_date"], json.dumps([values, comment])),
        )
    result["at"] = f"{section.label} row {row}"
    section.write(row, values, comment, item["state"] == "staged")
    with db() as connection:
        connection.execute("UPDATE excel_exports SET state = 'staged' WHERE kind = ? AND record_id = ?",
                           (kind, record_id))
    pending.append((kind, record_id))


def save_written(db, path, book, pending, result):
    result["at"] = "saving the workbook"
    check_book(book, path)
    book.Save()
    if not book.Saved:
        raise ExcelError("Excel did not confirm that the workbook was saved.")
    with db() as connection:
        connection.executemany("UPDATE excel_exports SET state = 'saved' WHERE kind = ? AND record_id = ?",
                               pending)
    result["exported"] = len(pending)
    result["at"] = None


def export_day(db, path, business_date):
    day = str(int(business_date[-2:]))
    result = {"sheet": day, "exported": 0, "full": 0, "other_workbooks": 0, "changed_records": 0, "message": None, "at": None}
    candidates = []
    with db() as connection:
        if reset_pending(connection, path, business_date):
            result["message"] = "A reset for this workbook and date is pending. Finish RESET before exporting again."
            return result
        for kind in ("sales", "cono", "expenses"):
            exchange = EXCHANGE_RETURN if kind == "sales" else ""
            rows = connection.execute(
                f"SELECT item.*, export.row_number, export.state, export.path, export.record_revision{exchange} "
                f"FROM {kind} AS item "
                "LEFT JOIN excel_exports AS export ON export.kind = ? AND export.record_id = item.id "
                f"WHERE item.business_date = ? AND item.deleted_at IS NULL AND {eligible(kind)} "
                "AND (export.state IS NULL OR export.state NOT IN ('saved', 'resetting', 'full')) "
                "ORDER BY export.row_number IS NULL, export.row_number, item.created_at, item.id", (kind, business_date))
            for row in rows:
                if row["state"] and row["record_revision"] != row["revision"]:
                    result["changed_records"] += 1
                elif row["path"] and workbook_key(row["path"]) != workbook_key(path):
                    result["other_workbooks"] += 1
                else:
                    item = {**dict(row), "kind": kind}
                    if kind == "cono":
                        item["invoice"] = json.loads(item["invoice"])
                    candidates.append(item)
    if not candidates:
        return result
    try:
        with open_excel() as applications:
            try:
                write_batch(applications, db, path, day, candidates, result)
            finally:
                del applications
    except ExcelError as exc:
        result["message"] = str(exc)
        if result["at"]:
            result["message"] += f' Stopped at {result["at"]}.'
        if result["exported"]:
            result["message"] += f' The {result["exported"]} row(s) written before it were saved.'
    return result


def tracked_rows(connection, kind, day=None):
    exchange = EXCHANGE_RETURN if kind == "sales" else ""
    date_filter = " AND COALESCE(export.business_date, item.business_date) = ?" if day else ""
    return connection.execute(
        f"SELECT item.*, export.state, export.path, export.row_number, export.record_revision, "
        f"export.written_json{exchange} FROM excel_exports AS export "
        f"JOIN {kind} AS item ON item.id = export.record_id WHERE export.kind = ?{date_filter}",
        (kind, day) if day else (kind,),
    )


def existing_export_values(kind, row):
    item = dict(row)
    if kind == "cono" and item["invoice"]:
        item["invoice"] = json.loads(item["invoice"])
    return export_values(kind, item)


def snapshot_legacy_exports(connection):
    for kind in ("sales", "cono", "expenses"):
        for row in tracked_rows(connection, kind).fetchall():
            if row["written_json"] or row["record_revision"] != row["revision"] or (kind == "cono" and not row["invoice"]):
                continue
            connection.execute("UPDATE excel_exports SET written_json = ?, business_date = ? "
                               "WHERE kind = ? AND record_id = ?",
                               (json.dumps(existing_export_values(kind, row)), row["business_date"], kind, row["id"]))


def reset_candidates(db, path, day):
    candidates = []
    with db() as connection:
        for kind in ("sales", "cono", "expenses"):
            rows = tracked_rows(connection, kind, day)
            for row in rows:
                if workbook_key(row["path"]) != workbook_key(path):
                    continue
                if row["written_json"]:
                    values, comment = json.loads(row["written_json"])
                else:
                    if row["record_revision"] != row["revision"]:
                        raise ExcelError(f'An older {kind} export on row {row["row_number"]} was edited in the app. '
                                         "Its original values were not recorded. Review that row in the workbook.")
                    values, comment = existing_export_values(kind, row)
                candidates.append((kind, row["id"], row["row_number"], values, comment, row["state"]))
    return candidates


def reset_day(db, path, business_date):
    day = str(int(business_date[-2:]))
    candidates = reset_candidates(db, path, business_date)
    if not candidates:
        return {"sheet": day, "cleared": 0}
    with open_excel() as applications:
        book, use_notes = selected_book(applications, path)
        if not book.Saved:
            book.Save()  # keep the owner's edits, then undo the export
            if not book.Saved:
                raise ExcelError("Excel did not save the file. Close any open dialog or cell edit in Excel, then try again.")
        sheet = daily_sheet(book, day)
        sections = {kind: ExportSection(sheet, kind, use_notes=use_notes)
                    for kind in dict.fromkeys(item[0] for item in candidates)}
        # A send that stopped before writing leaves a blank 'reserved' row: nothing to clear, just requeue it.
        # Full Excel Sheet entries were never written either: Undo save puts them back in the queue.
        unwritten = {(kind, record_id) for kind, record_id, row, _, _, state in candidates
                     if state == "full" or (state == "reserved" and sections[kind].row_is_blank(row))}
        for kind, record_id, row, values, comment, state in candidates:
            if (kind, record_id) not in unwritten:
                sections[kind].reset_cells(row, values, comment, resuming=state == "resetting")
        check_book(book, path)
        if not book.Saved:
            raise ExcelError("The workbook changed during review. Save or revert those edits and retry.")
        with db() as connection:
            connection.executemany(
                "UPDATE excel_exports SET state = 'resetting', business_date = ?, written_json = ? "
                "WHERE kind = ? AND record_id = ?",
                ((business_date, json.dumps([values, comment]), kind, record_id)
                 for kind, record_id, _, values, comment, _ in candidates),
            )
        for kind, record_id, row, values, comment, _ in candidates:
            if (kind, record_id) in unwritten:
                continue
            check_book(book, path)
            sections[kind].clear_export(row, values, comment)
        check_book(book, path)
        book.Save()
        if not book.Saved:
            raise ExcelError("The spreadsheet app did not confirm the reset was saved. Check the workbook and retry.")
    with db() as connection:
        connection.executemany(
            "DELETE FROM excel_exports WHERE kind = ? AND record_id = ?",
            ((kind, record_id) for kind, record_id, *_ in candidates),
        )
        connection.execute(
            "INSERT INTO record_history (section, action, name, recorded_at, before_json) "
            "VALUES ('DAILY REPORT', 'DELETED', 'Excel export reset', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?)",
            (json.dumps({"workbook": path, "business_date": business_date, "rows": len(candidates)}),),
        )
    return {"sheet": day, "cleared": len(candidates)}


MANUAL_PATH = "Entered by hand"


def mark_day_done(db, business_date):
    """Flag a day's waiting entries as already in Excel (typed by hand), without touching the workbook."""
    count = 0
    with db() as connection:
        for kind in ("sales", "cono", "expenses"):
            rows = connection.execute(
                f"SELECT item.id, item.revision FROM {kind} AS item "
                "LEFT JOIN excel_exports AS export ON export.kind = ? AND export.record_id = item.id "
                f"WHERE item.business_date = ? AND item.deleted_at IS NULL AND {eligible(kind)} "
                "AND export.state IS NULL" + (" AND item.invoice IS NOT NULL" if kind == "cono" else ""),
                (kind, business_date)).fetchall()
            for row in rows:
                connection.execute(
                    "INSERT INTO excel_exports (kind, record_id, path, row_number, state, record_revision, business_date) "
                    "VALUES (?, ?, ?, 0, 'saved', ?, ?)", (kind, row["id"], MANUAL_PATH, row["revision"], business_date))
                count += 1
    return count


def unmark_day_done(db, business_date):
    with db() as connection:
        return connection.execute("DELETE FROM excel_exports WHERE path = ? AND business_date = ?",
                                  (MANUAL_PATH, business_date)).rowcount

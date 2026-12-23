import json


# Keep user-facing snapshots small and leave revision counters and retry payloads out.
SOURCES = {
    "sales": ("'SALES'", "NEW.product", "product business_date weight_class qty purpose total_cents discount_cents deposit_cents reservation_state comment"),
    "refunds": ("'SALES'", "NEW.product", "product basis quantity_milli missing_kilos_milli credit_cents cash_cents replacement_id return_weight_class"),
    "expenses": ("'EXPENSES'", "NEW.description", "description business_date category amount_cents"),
    "cono": ("'CONO SERVICES'", "COALESCE(NEW.reference_no, UPPER(SUBSTR(NEW.id, 1, 8)))",
             "reference_no business_date kilos_milli fee_cents comment invoice"),
    "print_documents": ("CASE NEW.kind WHEN 'remit' THEN 'REMIT / MONEY' ELSE 'DAILY REPORT' END",
                        "NEW.kind", "business_date payload"),
}


def install_history(connection, *, import_products):
    connection.execute("""
        CREATE TABLE IF NOT EXISTS record_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            section TEXT NOT NULL, action TEXT NOT NULL, name TEXT NOT NULL,
            recorded_at TEXT NOT NULL, note TEXT, before_json TEXT, after_json TEXT
        )
    """)
    clock = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
    columns = "section, action, name, recorded_at, note, before_json, after_json"
    for table, (section, name, fields) in SOURCES.items():
        has_soft_delete = table != "print_documents"

        def snapshot(row):
            return "json_object(" + ", ".join(f"'{key}', {row}.{key}" for key in fields.split()) + ")"

        before, after = snapshot("OLD"), snapshot("NEW")
        changed = f"{before} IS NOT {after}"
        deleted = "OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL" if has_soft_delete else "0"
        operations = (
            ("insert", "INSERT", "1", "'CREATED'", "NULL", after),
            ("update", "UPDATE", f"({deleted}) OR ({changed})",
             f"CASE WHEN {deleted} THEN 'DELETED' ELSE 'EDITED' END", before,
             f"CASE WHEN {deleted} THEN NULL ELSE {after} END"),
        )
        for suffix, operation, condition, action, previous, current in operations:
            connection.execute(f"""
                CREATE TRIGGER IF NOT EXISTS history_{table}_{suffix} AFTER {operation} ON {table}
                WHEN {condition}
                BEGIN
                    INSERT INTO record_history ({columns})
                    VALUES ({section}, {action},
                            {name}, {clock}, NULL, {previous}, {current});
                END
            """)

    product_action = """CASE WHEN before_json IS NULL THEN 'CREATED'
                               WHEN after_json IS NULL THEN 'DELETED' ELSE 'EDITED' END"""
    product_name = "json_extract(COALESCE(after_json, before_json), '$.name')"
    if import_products:
        connection.execute(f"""
            INSERT INTO record_history ({columns})
            SELECT 'PRODUCT', {product_action}, {product_name}, recorded_at, action, before_json, after_json
            FROM product_history ORDER BY id
        """)
    connection.execute(f"""
        CREATE TRIGGER IF NOT EXISTS history_product_event AFTER INSERT ON product_history
        BEGIN
            INSERT INTO record_history ({columns})
            SELECT 'PRODUCT', {product_action}, {product_name}, recorded_at, action, before_json, after_json
            FROM product_history WHERE id = NEW.id;
        END
    """)
    for operation, old_value in (("INSERT", "NULL"), ("UPDATE", "OLD.value")):
        connection.execute(f"""
            CREATE TRIGGER IF NOT EXISTS history_settings_{operation.lower()} AFTER {operation} ON settings
            WHEN NEW.key = 'milling_catalog' AND NEW.value IS NOT {old_value}
            BEGIN
                INSERT INTO record_history ({columns})
                VALUES ('SERVICES', 'EDITED', 'Milling rates', {clock}, NULL, {old_value}, NEW.value);
            END
        """)
    connection.execute(f"""
        CREATE TRIGGER IF NOT EXISTS history_workbook_export AFTER UPDATE OF state ON excel_exports
        WHEN NEW.state = 'saved' AND OLD.state <> 'saved'
        BEGIN
            INSERT INTO record_history ({columns})
            VALUES ('DAILY REPORT', 'EDITED', 'Excel export', {clock}, NULL, NULL,
                json_object('register', NEW.kind, 'workbook', NEW.path, 'row_number', NEW.row_number));
        END
    """)


def history_details(row):
    return {
        "name": row["name"], "action": row["action"], "section": row["section"],
        "note": row["note"], "recorded_at": row["recorded_at"],
        "before": json.loads(row["before_json"]) if row["before_json"] else None,
        "after": json.loads(row["after_json"]) if row["after_json"] else None,
    }

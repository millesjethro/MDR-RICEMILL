"""Export to the verified DAILY CASH FLOW layout in an open spreadsheet."""

from contextlib import contextmanager
import ntpath
import re
import sys


WORKBOOK_EXTENSIONS = {".xlsx", ".xlsm", ".xlsb"}
# Only rows 4 to 100 of a day sheet may be written; the totals and headings sit above.
FIRST_DATA_ROW, LAST_DATA_ROW = 4, 100


class ExcelError(RuntimeError):
    pass


class SheetFull(ExcelError):
    """No row left in the section's 4-100 range without a value or note."""


def workbook_key(path):
    return ntpath.normcase(ntpath.normpath(path))


def workbook_info(book):
    path = str(book.FullName)
    drive, tail = ntpath.splitdrive(path)
    saved_path = bool(drive and tail.startswith(("\\", "/")))
    reason = None
    if not saved_path:
        reason = "Save this workbook to a Windows file path first."
    elif ntpath.splitext(path)[1].lower() not in WORKBOOK_EXTENSIONS:
        reason = "Use a modern .xlsx, .xlsm or .xlsb workbook for Excel comments."
    elif book.ReadOnly:
        reason = "This workbook is open read-only."
    elif book.IsAddin:
        reason = "This workbook is an Excel add-in."
    return {"name": str(book.Name), "path": path, "writable": reason is None, "reason": reason}


@contextmanager
def open_excel():
    if sys.platform != "win32":
        raise ExcelError("Workbook export needs Microsoft Excel or WPS Spreadsheet on Windows.")
    try:
        import pythoncom
        import pywintypes
        from win32com.client import dynamic
    except ImportError:
        raise ExcelError("Install pywin32 in the Python environment running MDR - RICE STORE.") from None

    pythoncom.CoInitialize()
    applications = []
    active_objects = []
    excel = None
    active = None
    try:
        for program in ("KET.Application", "Excel.Application"):
            try:
                active = pythoncom.GetActiveObject(pywintypes.IID(program))
                if active in active_objects:
                    continue
                excel = dynamic.Dispatch(active.QueryInterface(pythoncom.IID_IDispatch))
                # WPS also registers as Excel.Application and can report its name as Microsoft Excel.
                use_notes = program == "KET.Application" or any(
                    marker in str(excel.Path).casefold() for marker in ("kingsoft", "wps office")
                )
                applications.append((excel, use_notes))
                active_objects.append(active)
            except pywintypes.com_error:
                continue
        if not applications:
            raise ExcelError("Open your workbook in Excel or WPS Spreadsheet, then refresh the workbook list.")
        try:
            yield applications
        except pywintypes.com_error:
            raise ExcelError("The spreadsheet app rejected the request. Finish any cell edit or dialog, then try again.") from None
    finally:
        applications.clear()
        active_objects.clear()
        del excel, active
        pythoncom.CoUninitialize()


def inspect_books(applications):
    for app, use_notes in applications:
        books = app.Workbooks
        for index in range(1, books.Count + 1):
            book = books.Item(index)
            yield book, workbook_info(book), use_notes


def list_workbooks():
    with open_excel() as applications:
        return [info for _, info, _ in inspect_books(applications)]


def selected_book(applications, path):
    matches = [(book, info, use_notes) for book, info, use_notes in inspect_books(applications)
               if workbook_key(info["path"]) == workbook_key(path)]
    if len(matches) != 1:
        raise ExcelError("Open exactly one copy of the selected file in Excel or WPS Spreadsheet.")
    book, info, use_notes = matches[0]
    if not info["writable"]:
        raise ExcelError(info["reason"])
    return book, use_notes


SECTIONS = {
    "sales": {"label": "SALES", "first": "P", "last": "V", "comment": "P",
              "headers": {"P1": "SALES", "P2": "AMOUNT", "U2": "RICE", "V2": "RICE KL"},
              "totals": ("P3", "U3", "V3")},
    "cono": {"label": "SEMI CONO", "first": "A", "last": "F", "comment": "E",
             "headers": {"A1": "SEMI CONO", "A2": "REF #", "E2": "MF", "F2": "D2",
                         "B3": "50 KLS", "C3": "25 KLS", "D3": "KILOS"},
             # Older books total bags in row 4; the monthly template totals them in row 101.
             "totals": ("E3", "F3", "B4", "C4", "D4", "B101", "C101", "D101")},
    "expenses": {"label": "EXPENSES", "first": "W", "last": "X", "comment": None,
                 "headers": {"W1": "EXPENSES", "X2": "DESCRIPTION"}, "totals": ("W2", "W3")},
}


def export_values(kind, record):
    if kind == "expenses":
        return {"W": record["amount_cents"] / 100, "X": record["description"]}, ""

    comment = record["comment"] or ""
    if not comment.strip():
        comment = ""

    if kind == "sales":
        if record.get("reservation_id"):
            # Final payment on a reservation: money only. The rice was already counted when it was reserved.
            return {"P": record["total_cents"] / 100}, comment
        # A reservation exports only what has been paid so far, together with all of its rice.
        amount = record["deposit_cents"] if record.get("purpose") == "RESERVE" else record["total_cents"]
        # Others has no price: leave AMOUNT empty and send only the rice that went out, with its note
        # (see ExportSection.note_column for which cell holds the note).
        others = record.get("purpose") == "OTHERS"
        values = {} if others else {"P": amount / 100}
        returned_weight = record.get("returned_sack_weight_milli")
        if returned_weight is not None:
            # Refund coverage includes the nominal weight of each bag restocked.
            values["U"] = record["sacks"] - returned_weight / 50_000
        elif record["sacks"]:
            values["U"] = record["sacks"]
        if record["kilos_milli"]:
            values["V"] = record["kilos_milli"] / 1000
        if not values:
            values["P"] = 0  # an Others entry with no rice still needs a visible row for its note
        return values, comment

    invoice = record["invoice"]
    if invoice is None:
        raise ExcelError("This older cono record has no breakdown of 50 kg bags, 25 kg bags and loose kilograms.")
    entry = invoice["entry"]
    values = {"A": entry.get("reference_no") or record["id"].split("-")[0].upper(), "B": entry["bags_50"], "C": entry["bags_25"],
              "D": entry["loose"] / 1000, "E": invoice["milling_charge"] / 100}
    darak = sum(line["kilos"] for line in invoice["deductions"] if line["name"].casefold() == "darak (d2)")
    if darak:
        values["F"] = darak / 1000
    return values, comment


def check_book(book, path):
    if workbook_key(str(book.FullName)) != workbook_key(path) or book.ReadOnly:
        raise ExcelError("The selected workbook changed or became read-only. Reopen the writable file to retry.")


def daily_sheet(book, name):
    worksheets = book.Worksheets
    for index in range(1, worksheets.Count + 1):
        sheet = worksheets.Item(index)
        if str(sheet.Name) == name:
            # A protected sheet is fine as long as the rows we write are unlocked (checked per cell).
            return sheet
    raise ExcelError(f'Sheet "{name}" is missing from the chosen workbook.')


def header_text(value):
    return " ".join(re.sub(r"[-–—.]", " ", str(value)).upper().split())


class ExportSection:
    def __init__(self, sheet, kind, *, use_notes=False):
        self.sheet = sheet
        self.layout = SECTIONS[kind]
        self.label = self.layout["label"]
        self.use_notes = use_notes
        for address, expected in self.layout["headers"].items():
            if header_text(sheet.Range(address).Value2) != expected:
                raise ExcelError(f'{self.label} header at {address} differs from the reference workbook.')
        # Totals that are a =SUM over their own column mark the data rows; places without one are skipped.
        limits = {}
        for address in self.layout["totals"]:
            col = address[0]
            formula = str(sheet.Range(address).Formula).upper().replace("$", "").replace(" ", "")
            match = re.fullmatch(rf"=SUM\({col}(\d+):{col}(\d+)\)", formula)
            if match:
                limits[address] = tuple(map(int, match.groups()))
        if not limits:
            raise ExcelError(f'{self.label} has no total (=SUM) in {", ".join(self.layout["totals"])} to show its data rows.')
        # Never write on this section's headings, or on a total row above the data (older books: row 4).
        own_rows = max(*(int(address[1:]) for address in self.layout["headers"]),
                       *(int(address[1:]) for address, (start, _) in limits.items() if int(address[1:]) < start))
        self.first_row = max(FIRST_DATA_ROW, own_rows + 1, *(start for start, _ in limits.values()))
        self.last_row = min(LAST_DATA_ROW, *(end for _, end in limits.values()))
        if self.last_row < self.first_row:
            found = ", ".join(f"{address} rows {start}-{end}" for address, (start, end) in limits.items())
            raise ExcelError(f'{self.label} totals ({found}) leave no rows to write between {FIRST_DATA_ROW} and {LAST_DATA_ROW}.')
        self.free_rows = self.find_free_rows()

    def find_free_rows(self):
        """Every row from the top with no value and no note in this section, so gaps get filled too.
        Values are read in one block; notes are only checked on rows that have no values."""
        values = self.sheet.Range(self.bounds(self.first_row, self.last_row)).Formula
        empty = [self.first_row + index for index, row in enumerate(values)
                 if all(value in (None, "") for value in row)]
        return [row for row in empty if self.row_is_blank(row)]

    def bounds(self, first, last):
        return f'{self.layout["first"]}{first}:{self.layout["last"]}{last}'

    def note_column(self, values):
        """The note goes on AMOUNT. An Others row has no AMOUNT for bags, so its note goes on the column it
        fills: RICE for 50/25 KG, RICE Kl. for 5/10 KG. Per-KG Others writes AMOUNT 0 and keeps the note there."""
        column = self.layout["comment"]
        if column is None or column in values or not values:
            return column
        return next(iter(values))

    def cells(self, columns, row):
        return {column: self.sheet.Range(f"{column}{row}") for column in columns}

    def next_row(self):
        # The topmost row with no value and no note. A cleared row can still hold an old note (Delete keeps
        # notes); it is skipped and left as it is.
        if not self.free_rows:
            raise SheetFull(f'{self.label} is full: no row from {self.first_row} to {self.last_row} without a value or note.')
        return self.free_rows[0]

    def write(self, row, values, comment, staged):
        cells = self.cells(values, row)
        note_col = self.note_column(values)
        note_cell = cells.get(note_col) if note_col else None
        matches = all(cell.HasFormula is False and cell.Value2 == values[col] for col, cell in cells.items())
        note_matches = self.has_annotation(note_cell) == bool(comment)
        if staged and self.first_row <= row <= self.last_row and matches and note_matches:
            return

        if row not in self.free_rows:
            raise ExcelError(f'{self.label} row {row} is no longer free. Review it in Excel.')
        span = self.sheet.Range(self.bounds(row, row))
        if span.MergeCells is not False or any(value not in (None, "") for value in span.Formula[0]):
            raise ExcelError(f'{self.label} row {row} has merged or occupied cells.')
        section_columns = (chr(code) for code in range(ord(self.layout["first"]), ord(self.layout["last"]) + 1))
        for col, cell in self.cells(section_columns, row).items():
            if self.has_annotation(cell):
                raise ExcelError(f'{self.label} cell {col}{row} already has a comment or note. '
                                 'Delete or move it in Excel, save, then send again.')
        self.check_unlocked(cells, row, comment)
        add_method = "AddComment" if self.use_notes else "AddCommentThreaded"
        add_comment = getattr(note_cell, add_method, None)
        if comment and not callable(add_comment):
            raise ExcelError("This spreadsheet app cannot add comments to the selected workbook.")

        for col, cell in cells.items():
            if cell.Formula not in (None, ""):
                raise ExcelError(f'{self.label} cell {col}{row} was filled during the export. Review this row in Excel.')
            value = values[col]
            cell.Value2 = f"'{value}" if isinstance(value, str) else value
        if comment:
            add_comment(comment)
        if not all(cell.HasFormula is False and cell.Value2 == values[col] for col, cell in cells.items()):
            raise ExcelError(f'{self.label} row {row} could not be verified. Review it in Excel.')
        if comment and not self.has_annotation(note_cell):
            raise ExcelError(f'{self.label} row {row} was written, but its comment could not be verified.')
        self.free_rows.remove(row)

    def check_unlocked(self, cells, row, needs_note):
        """On a protected sheet, the cells we touch must be unlocked, and notes need 'Edit objects' allowed."""
        if not self.sheet.ProtectContents:
            return
        for col, cell in cells.items():
            if cell.Locked:
                raise ExcelError(f'{self.label} cell {col}{row} is locked on this protected sheet. '
                                 'Only unlocked rows can be filled.')
        if needs_note and self.sheet.ProtectDrawingObjects:
            raise ExcelError(f'{self.label} row {row} needs a note, but the sheet protection blocks notes. '
                             'Protect the sheet again with "Edit objects" allowed.')

    def row_is_blank(self, row):
        """True when this section's part of the row has no values and no comment or note."""
        span = self.sheet.Range(self.bounds(row, row))
        if any(value not in (None, "") for value in span.Formula[0]):
            return False
        columns = (chr(code) for code in range(ord(self.layout["first"]), ord(self.layout["last"]) + 1))
        return not any(self.has_annotation(cell) for cell in self.cells(columns, row).values())

    def has_annotation(self, cell):
        if getattr(cell, "Comment", None) is not None:
            return True
        if self.use_notes:
            # WPS returns an empty placeholder for CommentThreaded on every cell; it only has notes.
            return False
        return getattr(cell, "CommentThreaded", None) is not None

    def reset_cells(self, row, values, comment, *, resuming=False):
        if not self.first_row <= row <= self.last_row:
            raise ExcelError(f'{self.label} row {row} falls outside the data section.')
        cells = self.cells(values, row)
        note_col = self.note_column(values)
        note_cell = self.sheet.Range(f'{note_col}{row}') if comment and note_col else None
        annotation = None
        if note_cell is not None:
            # WPS only has notes; its CommentThreaded is an empty placeholder on every cell.
            for property_name in ("Comment",) if self.use_notes else ("Comment", "CommentThreaded"):
                present = getattr(note_cell, property_name, None)
                if present is None:
                    continue
                replies = getattr(present, "Replies", None) if property_name == "CommentThreaded" else None
                actual = present.Text
                actual = actual() if callable(actual) else actual
                if annotation is not None or (replies is not None and replies.Count) or (
                    str(actual).replace("\r\n", "\n").replace("\r", "\n") != comment
                ):
                    raise ExcelError(f'{self.label} row {row} has a changed comment. Review the workbook before resetting.')
                annotation = present
        filled = []
        for col, cell in cells.items():
            if cell.MergeCells is not False or cell.HasFormula is not False:
                raise ExcelError(f'{self.label} cell {col}{row} has a formula or is merged. Review the workbook before resetting.')
            if col != note_col or not comment:
                if self.has_annotation(cell):
                    raise ExcelError(f'{self.label} cell {col}{row} has a new comment. Review the workbook before resetting.')
            value = cell.Value2
            if value in (None, ""):
                continue
            if value != values[col]:
                raise ExcelError(f'{self.label} cell {col}{row} changed after export. Review the workbook before resetting.')
            filled.append(cell)
        if not resuming and (filled or annotation is not None) and (
            len(filled) != len(cells) or (comment and annotation is None)
        ):
            raise ExcelError(f'{self.label} row {row} was partially changed. Review the workbook before resetting.')
        return filled, annotation

    def clear_export(self, row, values, comment):
        cells, annotation = self.reset_cells(row, values, comment, resuming=True)
        self.check_unlocked(self.cells(values, row), row, annotation is not None)
        if annotation is not None:
            annotation.Delete()
        for cell in cells:
            cell.ClearContents()
        remaining, remaining_note = self.reset_cells(row, values, comment, resuming=True)
        if remaining or remaining_note is not None:
            raise ExcelError(f'{self.label} row {row} could not be cleared. Check the workbook before retrying.')



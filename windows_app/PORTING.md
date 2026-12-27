# Porting plan

Writing to your records is the dangerous part (stock, refunds, reservations, numbering, history),
so it is ported screen by screen, each with tests that compare against the web version's answers.
Until a screen is ported, it keeps working in the web version, and both can use the same file.

| Stage | What | Replaces (web version) |
|-------|------|------------------------|
| 1 (done) | Window, menu, 1080p/720p layouts, read Sales + Home | `index.html`, `style.css`, read half of `app.py` |
| 2 | Save/edit/remove sales, products and stock, reservations (Complete/Cancel), refunds. Tests for the stock rules. Creates the history/number triggers on a new file. | `sale_fields`, `update_sale_stock`, `adjust_stock`, `resolve_reservation`, `refund_sale`, `record_history.py` |
| 3 | Expenses, Remit, Milling (quote + receipt), Prices and Rates (auto-save) | `service_fields`, `milling.py`, `milling.js` |
| 4 | Daily Report: totals, Final Remit, Print in place | `documents.py`, `transactions.js`, receipt templates |
| 5 | Send to Excel / Already in Excel / Undo Save | `exporting.py`, `excel_bridge.py` |
| 6 | Cloud backup copies, installer, auto start | `Set up cloud backup.bat`, `backup_once` |

## Decisions still open
- **Excel (stage 5).** Flutter can't talk to Excel directly. Two ways: (a) a small PowerShell helper the app
  starts for each send, or (b) keep the existing Python Excel code as a command-line helper with no
  server. (b) reuses code that already works; (a) needs nothing extra installed. Excel is the one thing
  that can't be tested without your PC, so whichever we pick is tested by you first.
- **Printing (stage 4).** The `printing` package can send straight to the Windows default printer without
  a dialog, which gives the "just print" behavior without the browser's kiosk setting.
- **Both versions on one file.** Use one at a time until stage 3 is done; SQLite allows both, but the
  stock and numbering rules would be applied by two different programs.

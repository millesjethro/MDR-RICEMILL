# MDR - RICE STORE

## Start on Windows x64

1. Extract the entire ZIP into a folder you can write to, such as Documents.
2. Open the extracted `MDR - RICE STORE` folder and double-click `start.bat`. It runs in a minimized window and opens the app in your browser as soon as it is ready. Double-click `stop.bat` to stop it.
3. (Easiest) Double-click `Set up short address.bat` once and press Yes when Windows asks. After that, type `http://mdrricemillsales/` in Chrome or Edge, with no number, and bookmark it. Without that step, enter [mdrricemillsales.localhost:5081](http://mdrricemillsales.localhost:5081/) in your browser. You can also use [127.0.0.1:5081](http://127.0.0.1:5081/). The app runs with no window; double-click `stop.bat` when finished.

The app runs on this PC and can record transactions offline. The bundled runtime launches without a Python installation or first-run download. To export to a workbook, open it in desktop Microsoft Excel or WPS Spreadsheet.

The app creates an empty database the first time it starts. To move your existing records and settings, stop the old server and copy its entire `data` folder beside the portable `start.bat` before first launch.

If port 5081 is already in use, stop the other server or run `.\start.bat --port 5082` from PowerShell and open [127.0.0.1:5082](http://127.0.0.1:5082/).

### Optional local .com address

To use the exact name `mdrricemillsales.com` on this PC, add the following line to `C:\Windows\System32\drivers\etc\hosts` using an administrator-approved editor. [Microsoft Hosts File Editor guidance](https://learn.microsoft.com/en-us/windows/powertoys/hosts-file-editor)

```text
127.0.0.1 mdrricemillsales.com
```

Stop the current server and run `.\start.bat --local-com` from the project folder. Type `http://mdrricemillsales.com:5081/` in the address bar. The Hosts entry applies to that Windows PC. The app stays on this PC and is absent from public search results. You can remove the Hosts entry and run `start.bat` normally to go back to the default address.

## Open automatically when Windows starts

Double-click `Turn on auto start.bat` once. From then on, MDR - RICE STORE starts by itself each time you sign in to Windows with no black window at all, so it can't be closed by accident, and opens in your browser. To stop the app, double-click `stop.bat`. To go back to starting it by hand, double-click `Turn off auto start.bat`.

If you move the folder, run `Turn on auto start.bat` again from its new place.

## Plain-language screen names

The screens now use everyday words. The sections below still use the older names, so use this list to match them.

| Older name in this guide | Name on screen now |
| --- | --- |
| SERVICES | Prices and rates |
| CONO SERVICES | Milling (cono), with the button **Add a milling job** |
| REMIT / MONEY, Cash − Earned | Count cash, **Cash check** |
| Daily Report > Excel export | Daily report > **Send to Excel** |
| PURPOSE | **What is this for?** |
| Insert sale | **Record a sale** |
| Add product / Deduct product | **Add stock** / **Deduct stock** |
| Delete | **Remove** |
| Clear counts | **Start over** |
| Comments | **Read note** |

Home has four big buttons (record a sale, add a milling job, add an expense, close the day) and the **Help** button in the sidebar explains common jobs step by step. Under **Show me how**, each page lists its tasks (for example Sales: Add a sale, Delete a sale, Edit a sale, Print a receipt, Create a refund); pick one for a guided tour: the screen dims and a ring circles each part with a short explanation (Next, Back, End tour, or Esc). Tours only point and open the More menu; they never save or remove anything.

## Reservations and Excel

Reserved rice counts as sold on the day it is reserved, but only the money paid counts as money. The reservation is sent to Excel with the amount paid so far and all of its sacks or kilograms, and the remaining-rice counts drop right away. The daily report shows one line per product with the reserved quantity and the amount paid, and the Sales total is the amount paid, so the cash count matches the drawer. When the customer pays the rest, that payment is sent to Excel as money only, with no rice, because the rice was already counted. If a reservation is canceled, the rice returns to stock. If it was already sent to Excel, the app flags that Excel row for you to review.

## Enter records and print invoices

- **HOME** shows totals and records for today, the Monday–Saturday of the current week, the current calendar month, the current calendar year, or an inclusive custom date range. Presets use the Windows system date. New sales are dated today automatically and retain that date when edited. Expense and cono dates are editable.
- **SALES** calculates the total as `quantity × (unit price − peso discount per item)`. Registered products supply their unit price and weight. Enter a unit price for Other product. Saved sales retain the price used at entry when you keep the same product. Older manual-price sales keep their saved total unless you reselect a product. Each 50 KLS item counts as 1 sack and each 25 KLS item as 0.5 sack. Each 10 KLS or 5 KLS item counts as 10 or 5 kg, respectively. KLS and Other product entries use the amount and comment only in Excel. Sales comments appear on hover. On sales and cono records with a saved note, use **Comments** to read it.
- **PRODUCTS** shows physical inventory totals, excluding reserved rice (it already belongs to the customer), at current product prices and nominal package weights. **Stock** is the quantity currently available and **Reserved** is the quantity held. For KLS products with tracked stock, these quantities are in kilograms. Open **…** on a product to **ADD PRODUCT** or **DEDUCT PRODUCT**. Enter the quantity to change.
- In **Sales**, choose what the entry is for: **Sales** (customer pays, the default), **Reserve** (customer pays later, see below) or **Others**. **Others** has no price and takes the rice out of stock; type what it was for (cono, donation, box and so on) in the Note, which is required. Older Box, Cono and Donation entries keep their type. Sales, Reserve and Others go to Excel. An Others row has no AMOUNT: it shows the rice that went out (RICE / RICE Kl.) with your note. The note sits on RICE for 50 KG and 25 KG, on RICE Kl. for 5 KG and 10 KG, and on AMOUNT (written as 0) for per-KG products.
- **RESERVE** holds tracked stock for a customer. Enter the amount received under **Partial paid** and print the invoice to show the balance due. **Complete reservation** records the balance paid and clears the hold. **Cancel reservation** restores the stock and records any deposit returned as a local expense. Local earnings and the daily report count the deposit on the reservation date and the balance on the completion date. Excel gets the full sale on completion. A canceled reservation and its deposit refund stay local.
- **SERVICES** sets the milling fee per kg, per-piece rice sack prices, and Less By names and prices per kg. Add or remove named sack options in 25 kg or 50 kg sizes. Changes apply after you save the rates. Saved invoices retain their sack names and prices. Sorter, Binlad, and Darak (D2) are available after their rates are set. Set a rate of zero for a free item. Blank rates are unavailable for new invoices.
- In **CONO SERVICES**, enter the reference number and the processed quantities under 50 KG, 25 KG, and KG. That reference appears on the receipt and under **REF #** in Daily Cashflow. Select up to two rice sack types and add Less By items using the dropdowns. Milling charges use `(50 kg × 50 kg bag count + 25 kg × 25 kg bag count + loose kg) × milling rate`. The invoice total adds sack charges and subtracts the Less By amounts. Saved invoices retain their original rates. Use **PREVIEW RECEIPT** to check the 80 mm receipt, then **PRINT AND SAVE** to save the service and open the printer dialog.
- Use the receipt icon to open a sales, reservation or service invoice, or a refund receipt, then select its print button. Use an 80 mm roll in the printer settings, scale at 100% or Actual size, and turn off browser headers and footers. Paper feed and edge margins depend on the printer driver.
- **REMIT / MONEY** counts whole-peso denominations. The earnings panel adds today's sales and cono invoice totals, with an after-expenses figure below. **Cash − Earned** compares the counted cash with today's earnings before expenses. A short or over count appears in red, and a balanced count appears in green. The ₱20 row combines notes and coins of that value. [BSP banknote denominations](https://www.bsp.gov.ph/SitePages/CoinsAndNotes/NewGenerationCurrencyBanknotes.aspx) · [BSP coin denominations](https://www.bsp.gov.ph/Pages/CoinsAndNotes/Coins/NewGenerationCurrencyCoinSeries.aspx)
- Use **Edit** or **Remove** on an app record to update the local register. Edits and removals of previously exported records require separate review in Excel. The app retains the export history to prevent duplicate rows.
- Table rows show up to two action buttons. Open **…** to see additional actions. Tables with more than six rows scroll within the page.
- **HISTORY** lists changes across the registers and settings. Open the details icon to see what changed. Deleting a history entry keeps the original record in its register.

### Periods, remits, and return transactions

- The **Period** selector filters each register by its business date. Product List uses the registration date and History uses the event date. Select **All dates** to include older products whose registration date is unavailable. Remit / Money always compares cash against today's entries.
- In **Remit / Money**, count the cash, then choose **REMIT** beside **Clear counts**. Confirm the amount to save a remit receipt and add a **REMIT** expense for today. Edit the description, date, or denominations from the Expenses register. Removing a remit takes it out of Expenses and Print history. Remits are local only and excluded from Excel export. Use **Clear counts** when starting a new count.
- **Daily Report** is the bottom sidebar tab. **SALES** shows today's sales. **RICE COUNT** shows how many 50 KG, 25 KG, 10 KG and 5 KG sacks or packs are left for each rice, by name; 25 KG sacks are halved so they count as 50 KG sacks (the size is added only when one name comes in more than one size; sizes with none left are not printed; loose KLS is not counted). To print only the rice count, press **Print rice count** on the Product list. The count leaves out reserved rice, because it already belongs to the customer. A reservation's deposit line in the report shows the reserved quantity. The report also shows the current cash count as **FINAL REMIT**, remits and expenses, and milling transactions. Review the receipt preview and select **Save report**, then **Print saved report**. Saved reports and remit receipts are also available in **Print history** in Remit / Money. Use an 80 mm thermal roll, Actual size, and disable browser headers and footers.
- Open **REFUND** in **SALES** to record a new refund without an original sale ID. Select the returned product, choose whole items or kilograms where available, and enter the agreed cash refund or return credit. For a partly returned 25 or 50 kg bag, record the bag and enter the **Missing weight (kg)**. Each returned bag counts as one stocked unit. **Other product** records the refund without changing stock.
- For an exchange, choose a registered replacement and enter any discount in pesos per item or per kg. The app applies the discount before the return credit and calculates the amount to collect or refund. Cash refunds appear in Expenses and exchanges appear in Sales. Use the trash icon under **Refunds and exchanges** to reverse a refund's stock and cash entries. Review any existing Excel entries separately.
- Sales transactions and refunds share a nine-digit receipt number in `YYMMDDNNN` format. Each day starts at `000` and ends at `999`. The number appears on the printed receipt and stays out of the registers.

## Export to the shared Excel workbook

1. When ready to export, open the correct month's workbook in Microsoft Excel or WPS Spreadsheet in the same Windows session. Use the writable `.xlsx`, `.xlsm` or `.xlsb` file. If someone else has it locked and it opens read-only, wait until it can be opened with write access. Save any edits already in the workbook before beginning.
2. In MDR - RICE STORE, open **Daily Report**, then **Excel export**. Select the business date and choose the workbook by its full path. Verify the month yourself because the template's tabs are numbered only by day. A business date on the 7th goes to sheet `7`.
3. Review the counts and select **Export and save workbook**. The app saves the selected workbook after it verifies the batch. Products and old cono entries without an invoice breakdown are local records.

The exporter follows the matching day tab in the [DAILY CASH FLOW reference](https://docs.google.com/spreadsheets/d/1y4vRl64SgiG5fYIGydRyg7SZzaWQ6LbDOz249ttLAk8/edit). It reads the section's sum ranges in the Excel workbook to determine its usable rows and checks every column in the section before appending below the last occupied row.

| Section | Excel columns used | Comment |
| --- | --- | --- |
| SALES | `P` sale amount, `U` 50 kg sack equivalents for 50 KLS and 25 KLS, `V` kilograms for 10 KLS and 5 KLS | Excel Comment on `P` only when a sale comment was entered. |
| SEMI CONO | `A` reference number, `B` 50 kg bags, `C` 25 kg bags, `D` loose kg, `E` milling charge, `F` total Darak (D2) kg | Excel Comment on `E` when a service comment was entered. The invoice carries sack charges, deductions and the final total. |
| EXPENSES | `W` amount, `X` description | |

- The app checks the section headings and the workbook's total formulas to confirm the layout. It writes only in rows 4–100, filling each section from the top into the first row that has no value and no note (gaps between entries are filled too; rows that only hold an old note are skipped). Protected sheets are fine as long as those rows are unlocked. Entries that do not fit get the status **Full Excel Sheet**: later sends skip them, and **Undo save** puts them back in the queue. If a send stops partway, the rows already written are saved and only the rest is reported. The other sections, formulas and sheet structure are preserved.
- **RESET** is available for today's date in **EXCEL EXPORT**. It clears the app's recorded exports from the selected workbook and returns the local records to the export queue. It preserves the rest of the workbook. If an exported cell or note was changed in the workbook, the app asks you to review the affected row before retrying.
- WPS exports the text entered in the Comment box as a cell note. Microsoft Excel exports that text as a threaded comment. A blank Comment box leaves the cell unannotated. [WPS Range.AddComment documentation](https://open.wps.cn/documents/app-integration-dev/docs-center/online-preview-edit/client/Excel/Range) · [Excel Range.AddCommentThreaded documentation](https://learn.microsoft.com/en-us/office/vba/api/excel.range.addcommentthreaded)
- When both the returned and replacement products are 25 kg or 50 kg, the exchange row's `RICE` value is replacement bags sold minus bags returned, using `0.5` for a 25 kg bag and `1` for a 50 kg bag. An even exchange writes `0`. A partly returned bag counts at its nominal size when it is restocked. The original sale keeps its own sack count.
- If a network error interrupts export, review the reported row and workbook before retrying. The app records the workbook path and row before it writes and checks already-staged rows on retry. Reopen the same workbook and business date to retry. If the workbook contains partial or conflicting values, review the row with its owner first.
- Earlier Sales records flagged **Previously synced** or **Review old sync** are held out of this export because they may already be in another workbook. New sales are queued when saved.
- The picker lists workbooks in the running spreadsheet apps that Windows makes available. If the target is missing, finish any edit or dialog in your spreadsheet app, switch to the browser and select **Refresh**. Open only one copy of the workbook you want to export to.

## Back up local data

SQLite creates `data/rice-ledger.sqlite3` on first launch. When upgrading, keep the existing `data` folder alongside the project files. To make a backup, stop the server and copy the entire `data` folder. The Excel workbook has its own backup process.


## Send to Excel in one press

Keep only this month's Excel file open. On **Daily Report**, press **Send to Excel**: the app finds that file and sends every day of this month that still has entries waiting (today and any missed days), each to its own day sheet, then saves the file. There are no pop-ups. If the file had unsaved changes of your own, they are saved first. **Undo Save** (on the left) takes today's entries back out of the file so you can fix and send them again. If no Excel file, or more than one, is open, a message appears on the page. Entries from an earlier month are not sent this way; send those from that month's file with the full Send to Excel window.

Actions such as saving, removing, completing a reservation and undoing a save happen right away, with no "Are you sure?" panel. Removed records can still be seen in History.

On **Sales**, the filter at the top of the list has a **Reserved** choice. It shows every reservation that has not been completed, whatever its date.

## Cloud backup (Google Drive)

Install Google Drive for desktop on this PC and sign in, then double-click `Set up cloud backup.bat` once. While MDR - RICE STORE runs, it saves a safe copy of your records into `My Drive\MDR - RICE STORE backup` within a minute, and again every few minutes after something changes. Google Drive uploads it to the cloud. Besides the newest copy it keeps one copy per day for 30 days. `last-backup.txt` in that folder shows when the last copy was made.

If the records on this PC are ever lost, double-click `Restore from cloud backup.bat`. It asks you to type YES, keeps what is there as `rice-ledger-before-restore.sqlite3`, and puts the newest cloud copy back.

This is a backup, not live sharing: open the app on one PC only. Send to Excel still needs Excel on that PC.

### Daily files (one file per day)

Next to the database copies, the backup folder also has `daily files`: one small JSON file per day with that day's sales, expenses, milling, refunds and history, plus `index.json` listing every day with a fingerprint. Only days that changed are rewritten, so a problem in one file can only affect that one day. Products, prices and settings are in `_shared.json`. To use them, double-click `Restore from daily files.bat`: every day that passes its fingerprint check is restored, and a damaged day is skipped and listed on screen.

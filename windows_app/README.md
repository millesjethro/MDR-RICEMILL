# MDR - RICE STORE for Windows (Flutter) - stage 1

One program, one window, no server and no browser. It opens the same records file
(`rice-ledger.sqlite3`) as the web version, so nothing has to be converted.

**Stage 1 only reads your records. It cannot change or damage them.** The Sales screen shows your
real sales; the form on the left works out the total but does not save yet (stage 2).
Keep using the web version for everything else until the matching screen is ported.

## What you need on the PC that builds it (once)
1. Flutter for Windows (flutter.dev, "Install on Windows").
2. Visual Studio 2022 Community with the "Desktop development with C++" workload.

## First run
1. Extract this zip into a folder, for example `C:\mdr_rice_store`.
2. Open a terminal in that folder and run, one line at a time:
   ```
   flutter create --platforms=windows --project-name mdr_rice_store .
   del test\widget_test.dart
   flutter pub get
   flutter test
   flutter run -d windows
   ```
   `flutter create` adds the rest of the `windows` folder and keeps everything in `lib`, and keeps the
   MDR icon already in `windows\runner\resources\app_icon.ico` (used for the program file, the taskbar and the window).
3. The app looks for your records in this order:
   - the `RICE_LEDGER_DB` setting (full path to `rice-ledger.sqlite3`)
   - `data\rice-ledger.sqlite3` next to the program
   - `data\rice-ledger.sqlite3` in the folder you started it from

   While trying it, the easiest way is to copy a *copy* of your `data` folder into `C:\mdr_rice_store`.

## Making the real program and auto start
1. Double-click `release.bat` (it builds the program; takes a few minutes the first time).
2. It creates `release\MDR - RICE STORE`. Move that folder anywhere (for example `C:\MDR - RICE STORE`).
3. Copy your records into its `data` folder (`data\rice-ledger.sqlite3`).
4. Double-click `mdr_rice_store.exe` to open it, or run `Turn on auto start.bat` once so it opens by itself
   every time you sign in to Windows. `Turn off auto start.bat` undoes it.
Run `Turn on auto start.bat` again if you move the folder.

## Screen sizes
- 1920x1080 and larger: roomy layout (sidebar 270, larger text, taller rows).
- 1280x720: the same screens, tighter, so the whole table still fits. The window can't go smaller.
The switch happens by itself from the window size (`lib/core/screen_profile.dart`).

## Folder map
```
lib/
  main.dart                  starts the window, opens the records
  app.dart                   the app and the "can't open your records" message
  core/                      colors (theme.dart), screen sizes, money rules, date filters
  data/                      database.dart (opens the file), models.dart, repository.dart (reads)
  ui/shell.dart              left menu + page switching (same groups as the web version)
  ui/pages/                  home, sales (done), placeholders for the rest
  ui/widgets/                panel (card with heading), period filter ("Today" that opens sideways)
test/money_test.dart         checks money and date rules match the web version
assets/mdr-logo.png
```
See PORTING.md for what comes next.

import 'package:flutter/material.dart';
import 'package:window_manager/window_manager.dart';

import 'app.dart';
import 'core/screen_profile.dart';
import 'data/database.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  // One window, no browser, no server. 1280x720 is the smallest size the screens are drawn for.
  await windowManager.ensureInitialized();
  const options = WindowOptions(
    size: Size(1600, 900),
    minimumSize: Size(ScreenProfile.minWidth, ScreenProfile.minHeight),
    center: true,
    title: 'MDR - RICE STORE',
  );
  await windowManager.waitUntilReadyToShow(options, () async {
    await windowManager.maximize();
    await windowManager.show();
    await windowManager.focus();
  });

  // Open the existing records. Failing here shows a plain message instead of a blank window.
  final opened = await LedgerDatabase.open();
  runApp(MdrApp(database: opened.database, problem: opened.problem));
}

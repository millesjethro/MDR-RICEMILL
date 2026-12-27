import 'package:flutter/material.dart';

import 'core/theme.dart';
import 'data/database.dart';
import 'data/repository.dart';
import 'ui/shell.dart';

class MdrApp extends StatelessWidget {
  const MdrApp({super.key, required this.database, this.problem});

  final LedgerDatabase? database;
  final String? problem;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'MDR - RICE STORE',
      debugShowCheckedModeBanner: false,
      theme: buildTheme(),
      home: database == null
          ? _StartupProblem(message: problem ?? 'The records could not be opened.')
          : Shell(repository: Repository(database!)),
    );
  }
}

class _StartupProblem extends StatelessWidget {
  const _StartupProblem({required this.message});
  final String message;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 560),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('MDR - RICE STORE can’t open your records',
                  style: Theme.of(context).textTheme.headlineSmall),
              const SizedBox(height: 12),
              Text(message),
            ],
          ),
        ),
      ),
    );
  }
}

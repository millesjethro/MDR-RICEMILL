import 'package:flutter/material.dart';

import '../widgets/panel.dart';

/// Placeholder for the screens that are ported in later stages (see PORTING.md).
class StagePage extends StatelessWidget {
  const StagePage({super.key, required this.title});
  final String title;

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.topLeft,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 620),
        child: Panel(
          title: title,
          child: const Text(
            'This screen is not in the Windows app yet. Use the web version for it until it is added.',
          ),
        ),
      ),
    );
  }
}

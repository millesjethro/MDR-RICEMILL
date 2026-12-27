import 'package:flutter/material.dart';

import '../../core/theme.dart';

/// A white card with a heading, like the panels in the web version.
/// [trailing] sits on the opposite side of the heading (the filter goes there).
class Panel extends StatelessWidget {
  const Panel({super.key, required this.title, required this.child, this.trailing, this.expandChild = false});

  final String title;
  final Widget child;
  final Widget? trailing;

  /// True when [child] should fill the panel's height (a scrolling table).
  final bool expandChild;

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(
        color: Palette.surface,
        borderRadius: BorderRadius.circular(panelRadius),
        border: Border.all(color: Palette.line),
      ),
      padding: const EdgeInsets.all(18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: expandChild ? MainAxisSize.max : MainAxisSize.min,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(title,
                    style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700, color: Palette.brandDeep)),
              ),
              if (trailing != null) trailing!,
            ],
          ),
          const SizedBox(height: 14),
          if (expandChild) Expanded(child: child) else child,
        ],
      ),
    );
  }
}

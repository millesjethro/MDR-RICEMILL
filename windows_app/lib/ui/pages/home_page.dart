import 'package:flutter/material.dart';

import '../../core/money.dart';
import '../../core/theme.dart';
import '../../data/repository.dart';
import '../widgets/panel.dart';

class HomePage extends StatelessWidget {
  const HomePage({super.key, required this.repository, required this.onOpen});
  final Repository repository;
  final ValueChanged<String> onOpen;

  @override
  Widget build(BuildContext context) {
    final today = repository.today();
    return FutureBuilder(
      future: repository.sales(start: today, end: today),
      builder: (context, snapshot) {
        final sales = snapshot.data ?? const [];
        // Cash basis, like the web version: a reservation counts only what was paid.
        final total = sales.fold<int>(0, (sum, sale) => sum + sale.totalCents);
        return ListView(
          children: [
            Text('Today', style: Theme.of(context).textTheme.headlineSmall?.copyWith(color: Palette.brandDeep)),
            const SizedBox(height: 14),
            Wrap(
              spacing: 16,
              runSpacing: 16,
              children: [
                _Tile(label: 'Sales Today', value: pesos(total), caption: '${sales.length} entries', onTap: () => onOpen('Sales')),
                _Tile(label: 'Milling', value: 'Open', caption: 'Record a milling job', onTap: () => onOpen('Milling')),
                _Tile(label: 'Daily Report', value: 'Open', caption: 'Print and send to Excel', onTap: () => onOpen('Daily Report')),
              ],
            ),
            const SizedBox(height: 18),
            Panel(
              title: 'Records file',
              child: SelectableText(repository.databasePath, style: const TextStyle(color: Palette.muted)),
            ),
          ],
        );
      },
    );
  }
}

class _Tile extends StatelessWidget {
  const _Tile({required this.label, required this.value, required this.caption, required this.onTap});
  final String label;
  final String value;
  final String caption;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 300,
      child: Material(
        color: Palette.surface,
        borderRadius: BorderRadius.circular(panelRadius),
        child: InkWell(
          borderRadius: BorderRadius.circular(panelRadius),
          onTap: onTap,
          child: Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(panelRadius),
              border: Border.all(color: Palette.line),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(label, style: const TextStyle(color: Palette.muted, fontWeight: FontWeight.w600)),
                const SizedBox(height: 6),
                Text(value, style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w700, color: Palette.brandDeep)),
                const SizedBox(height: 4),
                Text(caption, style: const TextStyle(color: Palette.muted)),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

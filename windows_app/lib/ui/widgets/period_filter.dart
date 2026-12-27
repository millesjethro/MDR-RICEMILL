import 'package:flutter/material.dart';

import '../../core/periods.dart';
import '../../core/theme.dart';

/// "Today" by default. Pressing it opens the other choices sideways, then closes again.
class PeriodFilter extends StatefulWidget {
  const PeriodFilter({
    super.key,
    required this.value,
    required this.onChanged,
    this.allowReserved = false,
    this.picked,
    this.onPickedDate,
  });

  final Period value;
  final ValueChanged<Period> onChanged;
  final bool allowReserved;
  final DateTime? picked;
  final ValueChanged<DateTime>? onPickedDate;

  @override
  State<PeriodFilter> createState() => _PeriodFilterState();
}

class _PeriodFilterState extends State<PeriodFilter> {
  bool _open = false;

  List<Period> get _choices => [
        Period.today,
        Period.week,
        Period.month,
        Period.year,
        Period.all,
        Period.pickDate,
        if (widget.allowReserved) Period.reserved,
      ];

  Future<void> _choose(Period period) async {
    if (period == Period.pickDate && widget.onPickedDate != null) {
      final now = DateTime.now();
      final date = await showDatePicker(
        context: context,
        initialDate: widget.picked ?? now,
        firstDate: DateTime(2020),
        lastDate: DateTime(now.year + 1, 12, 31),
      );
      if (date == null) return;
      widget.onPickedDate!(date);
    }
    widget.onChanged(period);
    setState(() => _open = false);
  }

  @override
  Widget build(BuildContext context) {
    final shown = widget.value == Period.pickDate && widget.picked != null
        ? widget.picked!.toIso8601String().substring(0, 10)
        : widget.value.label;
    return AnimatedSize(
      duration: const Duration(milliseconds: 160),
      alignment: Alignment.centerRight,
      child: _open
          ? Wrap(
              spacing: 6,
              children: [
                for (final period in _choices)
                  ChoiceChip(
                    label: Text(period.label),
                    selected: period == widget.value,
                    onSelected: (_) => _choose(period),
                    selectedColor: Palette.wheat,
                  ),
              ],
            )
          : OutlinedButton.icon(
              onPressed: () => setState(() => _open = true),
              icon: const Icon(Icons.chevron_left),
              label: Text(shown),
              style: OutlinedButton.styleFrom(minimumSize: const Size(0, 40)),
            ),
    );
  }
}

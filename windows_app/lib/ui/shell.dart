import 'package:flutter/material.dart';

import '../core/screen_profile.dart';
import '../core/theme.dart';
import '../data/repository.dart';
import 'pages/home_page.dart';
import 'pages/sales_page.dart';
import 'pages/stage_page.dart';

class _Destination {
  const _Destination(this.label, this.icon);
  final String label;
  final IconData icon;
}

/// Menu groups, in the same order and wording as the web version.
const _groups = <(String?, List<_Destination>)>[
  (null, [_Destination('Home', Icons.home_outlined)]),
  ('Every Day', [
    _Destination('Sales', Icons.point_of_sale),
    _Destination('Milling', Icons.grain),
    _Destination('Expenses', Icons.receipt_long_outlined),
  ]),
  ('End of the Day', [_Destination('Daily Report', Icons.summarize_outlined)]),
  ('Set Up', [
    _Destination('Prices and Rates', Icons.sell_outlined),
    _Destination('Products and Stock', Icons.inventory_2_outlined),
    _Destination('History', Icons.history),
  ]),
];

class Shell extends StatefulWidget {
  const Shell({super.key, required this.repository});
  final Repository repository;

  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> {
  String _page = 'Home';

  Widget _body() {
    switch (_page) {
      case 'Home':
        return HomePage(repository: widget.repository, onOpen: (label) => setState(() => _page = label));
      case 'Sales':
        return SalesPage(repository: widget.repository);
      default:
        return StagePage(title: _page);
    }
  }

  @override
  Widget build(BuildContext context) {
    final profile = ScreenProfile.of(context);
    return Theme(
      data: Theme.of(context).copyWith(
        textTheme: Theme.of(context).textTheme.apply(fontSizeFactor: profile.baseFont / 16),
      ),
      child: Scaffold(
        body: Row(
          children: [
            _Sidebar(profile: profile, current: _page, onSelect: (label) => setState(() => _page = label)),
            Expanded(
              child: Padding(
                padding: EdgeInsets.all(profile.pagePadding),
                child: _body(),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Sidebar extends StatelessWidget {
  const _Sidebar({required this.profile, required this.current, required this.onSelect});
  final ScreenProfile profile;
  final String current;
  final ValueChanged<String> onSelect;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: profile.sidebarWidth,
      color: Palette.brand,
      child: ListView(
        padding: const EdgeInsets.symmetric(vertical: 18, horizontal: 12),
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(8, 0, 8, 18),
            child: Row(
              children: [
                Image.asset('assets/mdr-logo.png', width: 42, height: 42),
                const SizedBox(width: 10),
                const Expanded(
                  child: Text('MDR - RICE STORE',
                      style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 16)),
                ),
              ],
            ),
          ),
          for (final (heading, items) in _groups) ...[
            if (heading != null)
              Padding(
                padding: const EdgeInsets.fromLTRB(10, 16, 10, 6),
                child: Text(heading, style: const TextStyle(color: Palette.wheatDeep, fontWeight: FontWeight.w600)),
              ),
            for (final item in items)
              _NavItem(
                item: item,
                selected: item.label == current,
                onTap: () => onSelect(item.label),
              ),
          ],
        ],
      ),
    );
  }
}

class _NavItem extends StatelessWidget {
  const _NavItem({required this.item, required this.selected, required this.onTap});
  final _Destination item;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Material(
        color: selected ? Palette.wheat : Colors.transparent,
        borderRadius: BorderRadius.circular(controlRadius),
        child: InkWell(
          borderRadius: BorderRadius.circular(controlRadius),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
            child: Row(
              children: [
                Icon(item.icon, size: 20, color: selected ? Palette.brandDeep : Colors.white70),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(item.label,
                      style: TextStyle(
                        color: selected ? Palette.brandDeep : Colors.white,
                        fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
                      )),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

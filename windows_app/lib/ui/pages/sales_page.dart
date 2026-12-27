import 'package:flutter/material.dart';

import '../../core/money.dart';
import '../../core/periods.dart';
import '../../core/screen_profile.dart';
import '../../core/theme.dart';
import '../../data/models.dart';
import '../../data/repository.dart';
import '../widgets/panel.dart';
import '../widgets/period_filter.dart';

/// Sales: the entry form on the left (about a third), the table on the right.
class SalesPage extends StatefulWidget {
  const SalesPage({super.key, required this.repository});
  final Repository repository;

  @override
  State<SalesPage> createState() => _SalesPageState();
}

class _SalesPageState extends State<SalesPage> {
  Period _period = Period.today;
  DateTime? _picked;
  late Future<List<SaleRow>> _sales;
  late Future<List<Product>> _products;

  @override
  void initState() {
    super.initState();
    _products = widget.repository.products();
    _load();
  }

  void _load() {
    final range = rangeFor(_period, DateTime.now(), picked: _picked);
    _sales = widget.repository.sales(
      start: range?.start,
      end: range?.end,
      reservedOnly: _period == Period.reserved,
    );
  }

  @override
  Widget build(BuildContext context) {
    final profile = ScreenProfile.of(context);
    final form = FutureBuilder<List<Product>>(
      future: _products,
      builder: (context, snapshot) => _SaleForm(products: snapshot.data ?? const []),
    );
    final table = Panel(
      title: 'Sales',
      expandChild: true,
      trailing: PeriodFilter(
        value: _period,
        picked: _picked,
        allowReserved: true,
        onPickedDate: (date) => _picked = date,
        onChanged: (period) => setState(() {
          _period = period;
          _load();
        }),
      ),
      child: FutureBuilder<List<SaleRow>>(
        future: _sales,
        builder: (context, snapshot) {
          if (snapshot.connectionState != ConnectionState.done) {
            return const Center(child: CircularProgressIndicator());
          }
          if (snapshot.hasError) return Text('Could not read the sales.\n${snapshot.error}');
          return _SalesTable(rows: snapshot.data ?? const [], rowHeight: profile.rowHeight);
        },
      ),
    );

    return LayoutBuilder(
      builder: (context, box) {
        final formWidth = (box.maxWidth * profile.formFraction).clamp(340.0, 560.0);
        return Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(width: formWidth, child: SingleChildScrollView(child: form)),
            SizedBox(width: profile.pagePadding),
            Expanded(child: table),
          ],
        );
      },
    );
  }
}

// ---------------------------------------------------------------- table

class _SalesTable extends StatelessWidget {
  const _SalesTable({required this.rows, required this.rowHeight});
  final List<SaleRow> rows;
  final double rowHeight;

  static const _qty = 90.0;
  static const _money = 120.0;
  static const _action = 110.0;

  @override
  Widget build(BuildContext context) {
    if (rows.isEmpty) {
      return const Align(
        alignment: Alignment.topLeft,
        child: Text('No sales here yet. Use the form on the left to record one.'),
      );
    }
    return Column(
      children: [
        Container(
          color: Palette.tableLabel,
          height: rowHeight - 6,
          child: const Row(
            children: [
              SizedBox(width: _qty, child: _Cell('Qty', bold: true)),
              Expanded(child: _Cell('Product Name', bold: true)),
              SizedBox(width: _money, child: _Cell('Discount', bold: true, right: true)),
              SizedBox(width: _money, child: _Cell('Total', bold: true, right: true)),
              SizedBox(width: _action, child: _Cell('Action', bold: true)),
            ],
          ),
        ),
        Expanded(
          child: ListView.separated(
            itemCount: rows.length,
            separatorBuilder: (_, __) => const Divider(height: 1),
            itemBuilder: (context, index) {
              final sale = rows[index];
              final loose = sale.weightClass == 'KLS';
              return SizedBox(
                height: rowHeight,
                child: Row(
                  children: [
                    SizedBox(width: _qty, child: _Cell(loose ? '${sale.qty} kg' : '${sale.qty.toInt()}')),
                    Expanded(child: _ProductCell(sale: sale)),
                    SizedBox(width: _money, child: _Cell(sale.discountCents == 0 ? '' : pesos(sale.discountCents), right: true)),
                    SizedBox(width: _money, child: _Cell(pesos(sale.totalCents), right: true, bold: true)),
                    const SizedBox(width: _action, child: _Cell('')),
                  ],
                ),
              );
            },
          ),
        ),
      ],
    );
  }
}

class _Cell extends StatelessWidget {
  const _Cell(this.text, {this.bold = false, this.right = false});
  final String text;
  final bool bold;
  final bool right;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 10),
      child: Align(
        alignment: right ? Alignment.centerRight : Alignment.centerLeft,
        child: Text(text,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(fontWeight: bold ? FontWeight.w700 : FontWeight.w400)),
      ),
    );
  }
}

class _ProductCell extends StatelessWidget {
  const _ProductCell({required this.sale});
  final SaleRow sale;

  String? get _chip {
    if (sale.purpose == 'RESERVE') {
      return switch (sale.reservationState) {
        'completed' => 'Completed',
        'canceled' => 'Canceled',
        _ => 'Reserved',
      };
    }
    if (sale.purpose != 'SALES') return 'Others';
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final chip = _chip;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 10),
      child: Row(
        children: [
          Flexible(child: Text(sale.product, overflow: TextOverflow.ellipsis)),
          if (chip != null) ...[
            const SizedBox(width: 8),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
              decoration: BoxDecoration(color: Palette.wheat, borderRadius: BorderRadius.circular(20)),
              child: Text(chip, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
            ),
          ],
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------- form

class _SaleForm extends StatefulWidget {
  const _SaleForm({required this.products});
  final List<Product> products;

  @override
  State<_SaleForm> createState() => _SaleFormState();
}

class _SaleFormState extends State<_SaleForm> {
  static const _other = 'other';
  static const _order = ['50 KLS', '25 KLS', '10 KLS', '5 KLS', 'KLS'];

  String _purpose = 'SALES';
  String _selection = '';
  final _qty = TextEditingController();
  final _discount = TextEditingController();
  final _note = TextEditingController();

  @override
  void dispose() {
    _qty.dispose();
    _discount.dispose();
    _note.dispose();
    super.dispose();
  }

  Product? get _product {
    for (final product in widget.products) {
      if (product.id == _selection) return product;
    }
    return null;
  }

  /// Total shown under the form, worked out the same way as the web version.
  int? get _total {
    final product = _product;
    if (product == null || _purpose == 'OTHERS') return null;
    final units = parseUnits(_qty.text, product.isLoose ? 3 : 0);
    final discount = parseUnits(_discount.text.isEmpty ? '0' : _discount.text, 2);
    if (units == null || units == 0 || discount == null || discount > product.priceCents) return null;
    return saleTotalCents(
      units: units,
      unitPriceCents: product.priceCents,
      discountCents: discount,
      byWeight: product.isLoose,
    );
  }

  List<DropdownMenuItem<String>> _items() {
    final items = <DropdownMenuItem<String>>[];
    for (final weight in _order) {
      final group = widget.products.where((p) => p.weightClass == weight).toList();
      if (group.isEmpty) continue;
      items.add(DropdownMenuItem(
        value: 'header:$weight',
        enabled: false,
        child: Text(weight == 'KLS' ? 'KLS (loose, by the kilo)' : weight,
            style: const TextStyle(fontWeight: FontWeight.w700, color: Palette.muted)),
      ));
      for (final product in group) {
        items.add(DropdownMenuItem(
          value: product.id,
          child: Padding(
            padding: const EdgeInsets.only(left: 12),
            child: Text('${product.name}  ·  ${pesos(product.priceCents)}'),
          ),
        ));
      }
    }
    items.add(const DropdownMenuItem(value: _other, child: Text('Something Else (Type the Name)')));
    return items;
  }

  @override
  Widget build(BuildContext context) {
    final total = _total;
    final reserve = _purpose == 'RESERVE';
    return Panel(
      title: 'Record a Sale',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _PurposeRadios(
            value: _purpose,
            onChanged: (value) => setState(() => _purpose = value),
          ),
          const SizedBox(height: 14),
          InputDecorator(
            decoration: const InputDecoration(labelText: 'Product'),
            child: DropdownButtonHideUnderline(
              child: DropdownButton<String>(
                isExpanded: true,
                isDense: true,
                value: _selection.isEmpty ? null : _selection,
                hint: const Text('Choose a product'),
                items: _items(),
                onChanged: (value) => setState(() => _selection = value ?? ''),
              ),
            ),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _qty,
            decoration: InputDecoration(labelText: _product?.isLoose == true ? 'Kilos' : 'Quantity'),
            keyboardType: TextInputType.number,
            onChanged: (_) => setState(() {}),
          ),
          if (_purpose != 'OTHERS') ...[
            const SizedBox(height: 12),
            TextField(
              controller: _discount,
              decoration: const InputDecoration(labelText: 'Discount per Item (₱)'),
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              onChanged: (_) => setState(() {}),
            ),
          ],
          const SizedBox(height: 12),
          TextField(
            controller: _note,
            minLines: 2,
            maxLines: 3,
            decoration: InputDecoration(
              labelText: 'Note',
              hintText: _purpose == 'OTHERS' ? 'What is it for? e.g. Cono, donation, box' : null,
            ),
          ),
          if (_purpose != 'OTHERS') ...[
            const SizedBox(height: 14),
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(color: Palette.pale, borderRadius: BorderRadius.circular(controlRadius)),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(reserve ? 'Reservation Total' : 'Total'),
                  Text(total == null ? '–' : pesos(total),
                      style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
                ],
              ),
            ),
          ],
          const SizedBox(height: 16),
          FilledButton(
            onPressed: () => ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
              content: Text('Saving is added in the next stage. For now, record sales in the web version.'),
            )),
            child: Text(reserve ? 'Reserve' : 'Record Sale'),
          ),
        ],
      ),
    );
  }
}

class _PurposeRadios extends StatelessWidget {
  const _PurposeRadios({required this.value, required this.onChanged});
  final String value;
  final ValueChanged<String> onChanged;

  static const _choices = [('SALES', 'Sales'), ('RESERVE', 'Reserve'), ('OTHERS', 'Others')];

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        for (final (code, label) in _choices)
          Expanded(
            child: InkWell(
              borderRadius: BorderRadius.circular(controlRadius),
              onTap: () => onChanged(code),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Row(
                  children: [
                    Icon(code == value ? Icons.radio_button_checked : Icons.radio_button_unchecked,
                        color: code == value ? Palette.green : Palette.controlLine),
                    const SizedBox(width: 6),
                    Text(label, style: const TextStyle(fontWeight: FontWeight.w600)),
                  ],
                ),
              ),
            ),
          ),
      ],
    );
  }
}

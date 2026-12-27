import 'package:intl/intl.dart';

final _pesos = NumberFormat('#,##0.00', 'en_US');

/// Money is always stored as whole cents (same as the web version), never as a decimal.
String pesos(int cents) => '₱${_pesos.format(cents / 100)}';

/// Kilograms are stored in thousandths ("milli"), so 12.5 kg is 12500.
String kilos(int milli) {
  final text = (milli / 1000).toStringAsFixed(3);
  return text.replaceFirst(RegExp(r'\.?0+$'), '');
}

/// Same rule as the web version: 1–9 whole digits and up to [places] decimals, otherwise null.
/// "12.5" with places 2 gives 1250. Returns null when the text isn't valid.
int? parseUnits(String raw, int places) {
  final text = raw.trim();
  final pattern = places == 0
      ? RegExp(r'^[0-9]{1,9}$')
      : RegExp('^[0-9]{1,9}(\\.[0-9]{1,$places})?\$');
  if (!pattern.hasMatch(text)) return null;
  final parts = text.split('.');
  final whole = int.parse(parts[0]);
  final fraction = parts.length > 1 ? parts[1].padRight(places, '0') : ''.padRight(places, '0');
  var scale = 1;
  for (var i = 0; i < places; i++) {
    scale *= 10;
  }
  return whole * scale + (places == 0 ? 0 : int.parse(fraction));
}

/// Line total for a sale, exactly as the Python version: loose rice is priced per kilo
/// (quantity in thousandths, rounded to the cent), packed rice per item.
int saleTotalCents({
  required int units,
  required int unitPriceCents,
  required int discountCents,
  required bool byWeight,
}) {
  final net = unitPriceCents - discountCents;
  return byWeight ? (units * net + 500) ~/ 1000 : units * net;
}

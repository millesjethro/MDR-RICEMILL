import 'package:flutter_test/flutter_test.dart';
import 'package:mdr_rice_store/core/money.dart';
import 'package:mdr_rice_store/core/periods.dart';

void main() {
  test('parseUnits follows the web version rules', () {
    expect(parseUnits('12', 0), 12);
    expect(parseUnits('12.5', 2), 1250);
    expect(parseUnits('0.05', 2), 5);
    expect(parseUnits('12.345', 3), 12345);
    expect(parseUnits('12.5', 0), isNull);
    expect(parseUnits('12.345', 2), isNull);
    expect(parseUnits('abc', 2), isNull);
    expect(parseUnits('1234567890', 0), isNull);
  });

  test('sale totals', () {
    // 3 sacks at 1,950.00 with 50.00 off each
    expect(saleTotalCents(units: 3, unitPriceCents: 195000, discountCents: 5000, byWeight: false), 570000);
    // 2.5 kg of loose rice at 56.00 per kilo = 140.00
    expect(saleTotalCents(units: 2500, unitPriceCents: 5600, discountCents: 0, byWeight: true), 14000);
    // rounds to the nearest cent: 0.333 kg at 56.00 = 18.648 -> 18.65
    expect(saleTotalCents(units: 333, unitPriceCents: 5600, discountCents: 0, byWeight: true), 1865);
  });

  test('money text', () {
    expect(pesos(123456), '₱1,234.56');
    expect(kilos(12500), '12.5');
    expect(kilos(2000), '2');
  });

  test('periods', () {
    final day = DateTime(2026, 12, 24); // a Thursday
    expect(rangeFor(Period.week, day)!.start, '2026-12-21');
    expect(rangeFor(Period.week, day)!.end, '2026-12-26');
    expect(rangeFor(Period.month, day)!.end, '2026-12-31');
    expect(rangeFor(Period.all, day), isNull);
  });
}

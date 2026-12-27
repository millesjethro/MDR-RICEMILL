/// The "Show" filter on tables. Same choices and same dates as the web version
/// (a week runs Monday to Saturday).
enum Period { today, week, month, year, all, pickDate, reserved }

extension PeriodText on Period {
  String get label => switch (this) {
        Period.today => 'Today',
        Period.week => 'This Week',
        Period.month => 'This Month',
        Period.year => 'This Year',
        Period.all => 'All Dates',
        Period.pickDate => 'Pick a Date',
        Period.reserved => 'Reserved',
      };
}

String _iso(DateTime day) => day.toIso8601String().substring(0, 10);

/// First and last day for a period, or null when it covers every date.
({String start, String end})? rangeFor(Period period, DateTime today, {DateTime? picked}) {
  final day = DateTime.utc(today.year, today.month, today.day);
  switch (period) {
    case Period.today:
      return (start: _iso(day), end: _iso(day));
    case Period.week:
      final monday = day.subtract(Duration(days: (day.weekday + 6) % 7));
      return (start: _iso(monday), end: _iso(monday.add(const Duration(days: 5))));
    case Period.month:
      return (
        start: _iso(DateTime.utc(day.year, day.month, 1)),
        end: _iso(DateTime.utc(day.year, day.month + 1, 0)),
      );
    case Period.year:
      return (start: _iso(DateTime.utc(day.year, 1, 1)), end: _iso(DateTime.utc(day.year, 12, 31)));
    case Period.pickDate:
      final chosen = picked ?? today;
      final one = _iso(DateTime.utc(chosen.year, chosen.month, chosen.day));
      return (start: one, end: one);
    case Period.all:
    case Period.reserved:
      return null;
  }
}

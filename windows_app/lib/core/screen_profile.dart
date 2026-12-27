import 'package:flutter/widgets.dart';

/// The two screen sizes the app is drawn for: 1920x1080 and 1280x720.
/// Every size in between uses whichever one is closer; the window can't go below 1280x720.
class ScreenProfile {
  const ScreenProfile._({
    required this.name,
    required this.baseFont,
    required this.sidebarWidth,
    required this.pagePadding,
    required this.rowHeight,
    required this.formFraction,
  });

  static const double minWidth = 1280;
  static const double minHeight = 720;

  /// 1920x1080 screens: roomy.
  static const hd1080 = ScreenProfile._(
    name: '1080p',
    baseFont: 17,
    sidebarWidth: 270,
    pagePadding: 28,
    rowHeight: 52,
    formFraction: 1 / 3,
  );

  /// 1280x720 screens: the same screens, tighter, so the whole table still shows.
  static const hd720 = ScreenProfile._(
    name: '720p',
    baseFont: 15,
    sidebarWidth: 216,
    pagePadding: 16,
    rowHeight: 42,
    formFraction: 0.36,
  );

  final String name;
  final double baseFont;
  final double sidebarWidth;
  final double pagePadding;
  final double rowHeight;

  /// Share of the page the entry form takes on the left (the table gets the rest).
  final double formFraction;

  static ScreenProfile forSize(Size size) =>
      size.width >= 1600 && size.height >= 900 ? hd1080 : hd720;

  static ScreenProfile of(BuildContext context) =>
      forSize(MediaQuery.sizeOf(context));
}

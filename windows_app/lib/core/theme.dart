import 'package:flutter/material.dart';

/// Colors taken from static/style.css so the Windows app looks the same as the web version.
class Palette {
  static const ink = Color(0xFF182C23);
  static const muted = Color(0xFF4A5F54);
  static const brand = Color(0xFF163F32);
  static const brandDeep = Color(0xFF102921);
  static const green = Color(0xFF1F6A4B);
  static const greenHover = Color(0xFF17543B);
  static const pale = Color(0xFFE3EFE2);
  static const line = Color(0xFFD3DBCF);
  static const controlLine = Color(0xFF7F9485);
  static const canvas = Color(0xFFF1F4EE);
  static const surface = Color(0xFFFFFEFB);
  static const tableLabel = Color(0xFFEAF0E7);
  static const wheat = Color(0xFFEFE3C1);
  static const wheatDeep = Color(0xFFD9C88E);
  static const clay = Color(0xFF7B2F1F);
  static const clayBg = Color(0xFFFBE9E3);
}

const double panelRadius = 14;
const double controlRadius = 9;

ThemeData buildTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: Palette.green,
    brightness: Brightness.light,
  ).copyWith(
    primary: Palette.green,
    onPrimary: Colors.white,
    surface: Palette.surface,
    onSurface: Palette.ink,
    outline: Palette.controlLine,
    outlineVariant: Palette.line,
  );

  final inputBorder = OutlineInputBorder(
    borderRadius: BorderRadius.circular(controlRadius),
    borderSide: const BorderSide(color: Palette.controlLine),
  );

  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    fontFamily: 'Segoe UI',
    scaffoldBackgroundColor: Palette.canvas,
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      isDense: true,
      contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 14),
      border: inputBorder,
      enabledBorder: inputBorder,
      focusedBorder: inputBorder.copyWith(
        borderSide: const BorderSide(color: Palette.green, width: 2),
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: Palette.green,
        foregroundColor: Colors.white,
        minimumSize: const Size(0, 46),
        padding: const EdgeInsets.symmetric(horizontal: 20),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(controlRadius)),
        textStyle: const TextStyle(fontWeight: FontWeight.w600),
      ),
    ),
    outlinedButtonTheme: outlinedButtonThemeData(),
    dividerColor: Palette.line,
  );
}

OutlinedButtonThemeData outlinedButtonThemeData() => OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: Palette.green,
        minimumSize: const Size(0, 46),
        side: const BorderSide(color: Palette.controlLine),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(controlRadius)),
      ),
    );

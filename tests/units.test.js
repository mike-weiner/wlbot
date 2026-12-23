import { describe, expect, it } from 'vitest';

import { compassDirection, formatValue } from '../src/units.js';

describe('formatValue', () => {
  it.each([
    ['temperature', 41.24, '41.2 °F', '5.1 °C'],
    ['speed', 6, '6 mph', '10 km/h'],
    ['rain', 0.12, '0.12 in', '3.0 mm'],
    ['rainRate', 0.5, '0.50 in/h', '12.7 mm/h'],
    ['pressure', 30.01, '30.01 inHg', '1016.3 hPa'],
    ['pressureChange', 0.02, '+0.020 inHg', '+0.7 hPa'],
    ['pressureChange', -0.02, '-0.020 inHg', '-0.7 hPa'],
    ['percent', 78.4, '78%', '78%'],
    ['solar', 120.4, '120 W/m²', '120 W/m²'],
    ['number', 1.24, '1.2', '1.2'],
  ])('formats %s %d', (kind, value, imperial, metric) => {
    expect(formatValue(kind, value, 'imperial')).toBe(imperial);
    expect(formatValue(kind, value, 'metric')).toBe(metric);
  });

  it('defaults to imperial', () => {
    expect(formatValue('temperature', 32)).toBe('32.0 °F');
  });

  it('returns an empty string for missing values', () => {
    expect(formatValue('temperature', null)).toBe('');
    expect(formatValue('temperature', undefined)).toBe('');
    expect(formatValue('temperature', 'hot')).toBe('');
    expect(formatValue('temperature', Number.POSITIVE_INFINITY)).toBe('');
  });
});

describe('compassDirection', () => {
  it.each([
    [0, 'N'],
    [22.5, 'NNE'],
    [180, 'S'],
    [315, 'NW'],
    [359, 'N'],
    [360, 'N'],
    [-90, 'W'],
  ])('%d° is %s', (degrees, expected) => {
    expect(compassDirection(degrees)).toBe(expected);
  });

  it('returns an empty string for missing values', () => {
    expect(compassDirection(null)).toBe('');
  });
});

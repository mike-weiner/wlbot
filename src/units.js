/**
 * Formatting of WeatherLink values for text output. WeatherLink reports imperial
 * units (°F, mph, inches, inHg); metric output converts them. JSON and CSV output
 * are never converted, because WeatherLink's field names (such as rainfall_daily_in)
 * carry the unit.
 */

const round = (value, digits) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

const fixed = (value, digits) => round(value, digits).toFixed(digits);

const FORMATTERS = {
  temperature: {
    imperial: (f) => `${fixed(f, 1)} °F`,
    metric: (f) => `${fixed((f - 32) * 5 / 9, 1)} °C`,
  },
  speed: {
    imperial: (mph) => `${fixed(mph, 0)} mph`,
    metric: (mph) => `${fixed(mph * 1.609344, 0)} km/h`,
  },
  rain: {
    imperial: (inches) => `${fixed(inches, 2)} in`,
    metric: (inches) => `${fixed(inches * 25.4, 1)} mm`,
  },
  rainRate: {
    imperial: (inches) => `${fixed(inches, 2)} in/h`,
    metric: (inches) => `${fixed(inches * 25.4, 1)} mm/h`,
  },
  pressure: {
    imperial: (inHg) => `${fixed(inHg, 2)} inHg`,
    metric: (inHg) => `${fixed(inHg * 33.8638866667, 1)} hPa`,
  },
  pressureChange: {
    imperial: (inHg) => `${inHg > 0 ? '+' : ''}${fixed(inHg, 3)} inHg`,
    metric: (inHg) => `${inHg > 0 ? '+' : ''}${fixed(inHg * 33.8638866667, 1)} hPa`,
  },
  percent: {
    imperial: (value) => `${fixed(value, 0)}%`,
    metric: (value) => `${fixed(value, 0)}%`,
  },
  solar: {
    imperial: (value) => `${fixed(value, 0)} W/m²`,
    metric: (value) => `${fixed(value, 0)} W/m²`,
  },
  number: {
    imperial: (value) => String(round(value, 1)),
    metric: (value) => String(round(value, 1)),
  },
};

/**
 * Formats a value of the given kind in the given unit system.
 * Returns an empty string for a missing or non-numeric value.
 *
 * @param {keyof typeof FORMATTERS} kind
 * @param {unknown} value
 * @param {'imperial'|'metric'} units
 */
export function formatValue(kind, value, units = 'imperial') {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '';
  }
  return FORMATTERS[kind][units](value);
}

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

/** Converts a wind direction in degrees to a 16-point compass direction. */
export function compassDirection(degrees) {
  if (typeof degrees !== 'number' || !Number.isFinite(degrees)) {
    return '';
  }
  const normalized = ((degrees % 360) + 360) % 360;
  return COMPASS[Math.round(normalized / 22.5) % 16];
}

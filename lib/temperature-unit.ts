/**
 * lib/temperature-unit.ts — °F or °C when nobody chose
 *
 * Weather arrives in °F and the readout converts (`components/Home/dash`).
 * The default for a new widget follows the device's region, not one person's
 * habit: °F in the few places that use it, °C everywhere else. A widget's
 * own Units setting still wins.
 */
const FAHRENHEIT_REGIONS = new Set(["US", "BS", "BZ", "KY", "PW", "LR", "FM", "MH", "PR", "GU", "VI", "AS", "MP"])

export function temperatureUnitForLocale(locale?: string): "f" | "c" {
  let tag = locale
  if (!tag && typeof navigator !== "undefined") tag = navigator.language
  if (!tag) return "c"
  try {
    const region = new Intl.Locale(tag).maximize().region
    return region && FAHRENHEIT_REGIONS.has(region) ? "f" : "c"
  } catch {
    return "c"
  }
}

export const defaultTemperatureUnit = (): "f" | "c" => temperatureUnitForLocale()

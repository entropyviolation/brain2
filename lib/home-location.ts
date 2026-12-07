/**
 * lib/home-location.ts — Home city from where this device is
 *
 * Brain2 has no default home city (`lib/user-settings-store.ts`). A person
 * either types one in Settings → Home location, or lets the device say.
 * Nothing here prompts unasked: `autoLocateHome` runs only when the browser
 * has already been given permission, and the Settings button is an explicit ask.
 * The coordinates are rounded to about a kilometre before the one reverse
 * lookup (BigDataCloud's keyless client endpoint) and are kept as the city's
 * sun place, so sun times work with no second lookup.
 */
import { searchCities } from "@/lib/city-search"
import { useSunTimesStore } from "@/lib/sun-times-store"
import { useUserSettingsStore } from "@/lib/user-settings-store"

export type HomeFix = { lat: number; lng: number; label: string }

export function roundForLookup(n: number): number {
  return Math.round(n * 100) / 100
}

/** "Portland, Oregon" style label from the reverse-lookup payload, or "". */
export function labelFromReverse(data: { city?: string; locality?: string; principalSubdivision?: string; countryName?: string } | null): string {
  if (!data) return ""
  const place = (data.city || data.locality || "").trim()
  if (!place) return ""
  const region = (data.principalSubdivision || data.countryName || "").trim()
  return region && region.toLowerCase() !== place.toLowerCase() ? `${place}, ${region}` : place
}

export async function reverseLabel(lat: number, lng: number, fetchImpl: typeof fetch = fetch): Promise<string> {
  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${roundForLookup(lat)}&longitude=${roundForLookup(lng)}&localityLanguage=en`
    const res = await fetchImpl(url)
    if (!res.ok) return ""
    return labelFromReverse(await res.json())
  } catch {
    return ""
  }
}

function position(): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) return resolve(null)
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 3_600_000 },
    )
  })
}

/** Ask the device where it is and name the place. Null when refused or unnamed. */
export async function locateHome(): Promise<HomeFix | null> {
  const here = await position()
  if (!here) return null
  const label = await reverseLabel(here.lat, here.lng)
  return label ? { ...here, label } : null
}

/** Save a fix as the home city and remember its sun place. */
export function applyHomeFix(fix: HomeFix): void {
  useUserSettingsStore.getState().setHomeCity(fix.label)
  useSunTimesStore.getState().rememberPlaceIfAbsent(fix.label, { lat: fix.lat, lng: fix.lng, name: fix.label })
}

/** True when the browser already holds a location grant. Never prompts. */
export async function locationAlreadyGranted(): Promise<boolean> {
  try {
    const status = await navigator.permissions?.query({ name: "geolocation" as PermissionName })
    return status?.state === "granted"
  } catch {
    return false
  }
}

/** Fill an empty home city from the device, only if permission is already given. */
export async function autoLocateHome(): Promise<boolean> {
  if (useUserSettingsStore.getState().homeCity.trim()) return false
  if (!(await locationAlreadyGranted())) return false
  const fix = await locateHome()
  if (!fix || useUserSettingsStore.getState().homeCity.trim()) return false
  applyHomeFix(fix)
  return true
}

/** Make sure the saved home city has a sun place (pin). Looks the city up once; no-op when it has one. */
export async function ensureHomePlace(city = useUserSettingsStore.getState().homeCity): Promise<void> {
  const name = city.trim()
  if (!name || useSunTimesStore.getState().places[name]) return
  const [hit] = await searchCities(name, 1)
  if (hit) useSunTimesStore.getState().rememberPlaceIfAbsent(name, { lat: hit.lat, lng: hit.lng, name })
}

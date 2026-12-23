import { getPref, setPref } from './prefs.ts';
import REGIONS from './regions.json' with { type: 'json' };

// The region preference's data and logic — the curated list, the detection heuristic, and
// get/set/resolve for the stored value — with no DOM/UI code of its own (see prefsPopover.tsx
// for the actual `<select>` this backs).

// Curated rather than the full ISO 3166-1 list — these are the regions with meaningfully
// distinct Steam pricing/currency; ITAD's `country` param accepts any 2-letter code, but a
// bare dropdown of ~250 countries is worse UX than a short, deliberate list for a feature
// that only exists to compare prices at a glance. The EU/Eurozone entry deliberately leads
// with "Europe" in its own label (rather than "Germany / EU") — `DE` is just the ISO code
// Steam/ITAD happen to key Eurozone pricing off, an implementation detail nobody picking a
// region cares about; the concept being selected is "Europe", not specifically Germany.
export interface CountryOption {
  code: string;
  currency: string; // the currency the region prices in
  label: string;
}
// The list itself is in regions.json, shared with server.js, which accepts no other `country`.
export const COUNTRY_OPTIONS: CountryOption[] = REGIONS.map(({ code, name, currency }) => ({
  code,
  currency,
  label: `${name} (${currency})`,
}));

// IANA timezone → curated COUNTRY_OPTIONS code, used by detectCountry below as a stronger
// location signal than `navigator.language` (see its own comment). Deliberately not
// exhaustive — same "curated, not the full list" reasoning as COUNTRY_OPTIONS itself — just
// enough well-known zones per country to cover the common case; a zone that isn't listed here
// simply falls through to the language-based guess rather than being misclassified. Zones that
// don't unambiguously identify one of these countries (e.g. many "America/*" zones are shared
// between the US and Canada) are deliberately left out rather than guessed. The DE bucket
// covers Eurozone countries generally since Steam prices the euro itself, not each Eurozone
// country individually — but only actual euro-using EU countries; EU members with their own
// currency (Sweden/Poland/Czechia/Hungary/Denmark, etc.) are left unmapped rather than
// incorrectly bucketed into EUR pricing.
export const TIMEZONE_COUNTRY: Record<string, string> = {
  'Europe/London': 'GB',
  'Europe/Berlin': 'DE',
  'Europe/Paris': 'DE',
  'Europe/Madrid': 'DE',
  'Europe/Rome': 'DE',
  'Europe/Amsterdam': 'DE',
  'Europe/Brussels': 'DE',
  'Europe/Vienna': 'DE',
  'Europe/Dublin': 'DE',
  'Europe/Lisbon': 'DE',
  'Europe/Helsinki': 'DE',
  'Europe/Luxembourg': 'DE',
  'Europe/Athens': 'DE',
  'America/Toronto': 'CA',
  'America/Vancouver': 'CA',
  'America/Edmonton': 'CA',
  'America/Winnipeg': 'CA',
  'America/Halifax': 'CA',
  'America/St_Johns': 'CA',
  'Australia/Sydney': 'AU',
  'Australia/Melbourne': 'AU',
  'Australia/Brisbane': 'AU',
  'Australia/Perth': 'AU',
  'Australia/Adelaide': 'AU',
  'Australia/Darwin': 'AU',
  'Australia/Hobart': 'AU',
  'Asia/Tokyo': 'JP',
  'America/Sao_Paulo': 'BR',
  'America/Manaus': 'BR',
  'America/Bahia': 'BR',
  'America/Fortaleza': 'BR',
  'Europe/Moscow': 'RU',
  'Asia/Yekaterinburg': 'RU',
  'Asia/Novosibirsk': 'RU',
  'Asia/Vladivostok': 'RU',
  'Asia/Krasnoyarsk': 'RU',
  'Asia/Irkutsk': 'RU',
  'Europe/Istanbul': 'TR',
  'Europe/Kyiv': 'UA',
  'Europe/Kiev': 'UA', // Kiev is the older alias for the same zone
  'America/Argentina/Buenos_Aires': 'AR',
  'America/Argentina/Cordoba': 'AR',
  'Asia/Kolkata': 'IN',
  'Asia/Calcutta': 'IN', // Calcutta is the older alias for the same zone
  'Asia/Shanghai': 'CN',
  'Asia/Urumqi': 'CN',
  'Asia/Seoul': 'KR',
  'America/Mexico_City': 'MX',
  'America/Tijuana': 'MX',
  'America/Cancun': 'MX',
};

// Best-effort location detection, falling back to US when nothing below matches or the browser
// doesn't support the APIs involved. Tries the OS timezone (via TIMEZONE_COUNTRY above) before
// `navigator.language`: language reflects a UI preference, not where the user actually is, and
// very commonly stays "en-US" (or another English variant) regardless of physical location —
// confirmed live on a machine with `LANG=en_US.UTF-8` but an OS timezone of "Europe/Paris",
// which `Intl.Locale('en-US').maximize().region` resolves straight to "US" while the timezone
// correctly implies a Eurozone country. The timezone isn't infallible either (a US expat who
// never changed their laptop's clock would still misdetect), but it's a meaningfully better
// default than a language tag that many browsers leave on its out-of-the-box value forever.
export function detectCountry(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const zoned = TIMEZONE_COUNTRY[tz];
    if (zoned) return zoned;
  } catch {
    /* Intl.DateTimeFormat unsupported */
  }
  try {
    const region = new Intl.Locale(navigator.language).maximize().region;
    if (region != null && COUNTRY_OPTIONS.some((c) => c.code === region)) return region;
  } catch {
    /* Intl.Locale unsupported or unparseable navigator.language */
  }
  return 'US';
}

// Sentinel value for "always track auto-detection, don't pin a fixed region" — the region
// picker's own default entry (see prefsPopover.tsx's PrefsPanel) and the default when
// nothing has been explicitly chosen yet. Deliberately not one of the real 2-letter ISO codes
// above, so it can never collide with a genuine country selection.
export const AUTO_COUNTRY = 'auto';

// One shared preference, not per-page — this is "what currency do I want to see prices in". Stored via
// prefs.ts (getPref/setPref) under the 'region' key, so it syncs like every other preference.
const REGION_PREF_KEY = 'region';

// Whatever was last explicitly picked (a real code, or AUTO_COUNTRY), or AUTO_COUNTRY when
// nothing was ever picked, storage is unavailable (private browsing, cleared site data), or the
// stored value isn't recognized (an old/foreign value). Never throws.
export function getStoredRegion(): string {
  const v = getPref<string>(REGION_PREF_KEY);
  if (v === AUTO_COUNTRY || (v != null && COUNTRY_OPTIONS.some((c) => c.code === v))) return v;
  return AUTO_COUNTRY;
}
// Fired on `window` on every change, regardless of which UI triggered it — the nav bar's own
// ⚙ Preferences popover (prefsPopover.tsx) is the only picker, but a plain broadcast lets any other
// source of a change (a sync) know nothing about who's listening.
// Display label for an already-resolved region code (i.e. what currentRegion returned, never
// AUTO_COUNTRY) — backs the read-only "Prices in ⟨region⟩" readouts next to the app's price
// tables, which state which region's prices are on screen without offering a second place to
// change it (the ⚙ Preferences popover owns that). Falls back to the bare code for a region
// that isn't in the curated list: detectCountry only ever returns codes from it, but a code
// stored by an older/other version of the app shouldn't render as nothing.
export function regionLabel(code: string): string {
  return COUNTRY_OPTIONS.find((c) => c.code === code)?.label ?? code;
}

export function setStoredRegion(value: string): void {
  setPref(REGION_PREF_KEY, value);
}

// Resolves whatever the picker is currently set to (a real code, or AUTO_COUNTRY) to an actual
// 2-letter country code to send upstream — the one place `detectCountry()` gets consulted for
// a *live* value, so "Auto-detect" always tracks the current OS/browser signals rather than
// freezing whatever they happened to resolve to at picker-population time.
export function currentRegion(): string {
  const selected = getStoredRegion();
  return selected === AUTO_COUNTRY ? detectCountry() : selected;
}

// The currency prices are shown in for the current region.
export function regionCurrency(): string {
  const region = currentRegion();
  return COUNTRY_OPTIONS.find((c) => c.code === region)?.currency ?? 'USD';
}

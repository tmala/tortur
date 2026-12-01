/**
 * weather.ts – Tjeneste for oppslag av nåværende vær fra Open-Meteo.
 *
 * Dokumentasjon: https://open-meteo.com/en/docs
 * Bruker WMO Weather interpretation codes (WW) for kortfattet norsk værbeskrivelse.
 */

export interface CurrentWeatherData {
  temperature: number | null
  weatherCode: number | null
}

/**
 * Oversetter WMO-værkode (WW) til en kortfattet norsk beskrivelse.
 */
export function describeWmoWeatherCode(code: number): string | null {
  switch (code) {
    case 0:
      return 'Klarvær'
    case 1:
      return 'Lettskyet'
    case 2:
      return 'Delvis skyet'
    case 3:
      return 'Overskyet'
    case 45:
      return 'Tåke'
    case 48:
      return 'Rimtåke'
    case 51:
      return 'Lett yr'
    case 53:
      return 'Yr'
    case 55:
      return 'Tett yr'
    case 56:
      return 'Lett underkjølt yr'
    case 57:
      return 'Underkjølt yr'
    case 61:
      return 'Lett regn'
    case 63:
      return 'Regn'
    case 65:
      return 'Kraftig regn'
    case 66:
      return 'Lett underkjølt regn'
    case 67:
      return 'Kraftig underkjølt regn'
    case 71:
      return 'Lett snø'
    case 73:
      return 'Snø'
    case 75:
      return 'Kraftig snø'
    case 77:
      return 'Snøkorn'
    case 80:
      return 'Lette regnbyger'
    case 81:
      return 'Regnbyger'
    case 82:
      return 'Kraftige regnbyger'
    case 85:
      return 'Lette snøbyger'
    case 86:
      return 'Kraftige snøbyger'
    case 95:
      return 'Tordenvær'
    case 96:
      return 'Tordenvær med lett hagl'
    case 99:
      return 'Tordenvær med kraftig hagl'
    default:
      return null
  }
}

/**
 * Ekstraherer temperatur og WMO-værkode fra et Open-Meteo-svarobjekt.
 */
export function extractCurrentWeather(data: unknown): CurrentWeatherData | null {
  if (!data || typeof data !== 'object') return null
  const root = data as Record<string, unknown>
  const current = root.current
  if (!current || typeof current !== 'object') return null

  const currObj = current as Record<string, unknown>
  const rawTemp = currObj.temperature_2m
  const rawCode = currObj.weather_code

  const temperature =
    typeof rawTemp === 'number' && Number.isFinite(rawTemp) && rawTemp >= -90 && rawTemp <= 70
      ? rawTemp
      : null

  const weatherCode =
    typeof rawCode === 'number' && Number.isInteger(rawCode) && rawCode >= 0 && rawCode <= 99
      ? rawCode
      : null

  if (temperature === null && weatherCode === null) return null
  return { temperature, weatherCode }
}

/**
 * Formaterer en kortfattet værbeskrivelse egnet som standardtekst ved innsjekking,
 * f.eks. "Lett regn, 8° C " (med avsluttende mellomrom slik at brukeren kan skrive videre).
 */
export function formatWeatherSummary(weather: CurrentWeatherData): string | null {
  const weatherText = weather.weatherCode !== null ? describeWmoWeatherCode(weather.weatherCode) : null
  const roundedTemp =
    weather.temperature !== null ? Math.round(weather.temperature) || 0 : null

  if (weatherText && roundedTemp !== null) {
    return `${weatherText}, ${roundedTemp}° C `
  }
  if (weatherText) {
    return `${weatherText} `
  }
  if (roundedTemp !== null) {
    return `${roundedTemp}° C `
  }
  return null
}

/**
 * Henter nåværende vær for gitte koordinater fra Open-Meteo og returnerer
 * en kortfattet norsk værbeskrivelse, eller null hvis oppslaget feiler/avbrytes.
 */
export async function fetchWeatherSummary(
  lat: number,
  lng: number,
  externalSignal?: AbortSignal,
): Promise<string | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null
  }

  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}&current=temperature_2m,weather_code`
  const controller = new AbortController()
  const timeoutId = setTimeout(() => {
    controller.abort()
  }, 8000)

  const onExternalAbort = () => controller.abort()
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timeoutId)
      return null
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true })
  }

  try {
    const res = await fetch(url, { signal: controller.signal })
    if (!res.ok) return null
    const data: unknown = await res.json()
    const weather = extractCurrentWeather(data)
    if (!weather) return null
    return formatWeatherSummary(weather)
  } catch (err: unknown) {
    if (
      (err instanceof DOMException && err.name === 'AbortError') ||
      (err instanceof Error && err.name === 'AbortError')
    ) {
      return null
    }
    console.warn('[Weather] Kunne ikke hente værdata fra Open-Meteo:', err)
    return null
  } finally {
    clearTimeout(timeoutId)
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort)
    }
  }
}

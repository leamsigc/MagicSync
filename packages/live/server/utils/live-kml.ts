/**
 * Minimal KML importer for travel places.
 *
 * Parses `<Placemark>` blocks with a regex scanner (no XML dependency in
 * the live layer): name, description and the first `<coordinates>`
 * `lng,lat[,alt]` triple. Invalid placemarks are skipped, never fatal —
 * the import reports how many were created.
 */

export interface KmlPlace {
  name: string
  lat: number
  lng: number
  text: string | null
}

function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, '&')
}

function stripTags(value: string): string {
  return decodeEntities(value.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
}

function tagText(block: string, tag: string): string | null {
  const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'))
  return match ? stripTags(match[1]) : null
}

export function parseKmlPlaces(xml: string): KmlPlace[] {
  if (!xml || !xml.includes('<Placemark')) return []
  const places: KmlPlace[] = []
  const placemarks = xml.match(/<Placemark[\s\S]*?<\/Placemark>/gi) ?? []
  for (const block of placemarks) {
    const coordsMatch = block.match(/<coordinates[^>]*>([\s\S]*?)<\/coordinates>/i)
    if (!coordsMatch) continue
    const first = coordsMatch[1].trim().split(/\s+/)[0]
    if (!first) continue
    const [lngRaw, latRaw] = first.split(',')
    const lng = Number(lngRaw)
    const lat = Number(latRaw)
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) continue
    places.push({
      name: tagText(block, 'name') || 'Imported place',
      lat,
      lng,
      text: tagText(block, 'description')
    })
  }
  return places
}

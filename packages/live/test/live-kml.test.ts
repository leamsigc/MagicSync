import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { parseKmlPlaces } from '../server/utils/live-kml.ts'

const KML = `<?xml version="1.0"?><kml><Document>
<Placemark><name>Beach</name><description>Sun &amp; sand</description>
<Point><coordinates>-122.4,37.8,0</coordinates></Point></Placemark>
<Placemark><name>Bad</name><Point><coordinates>999,999</coordinates></Point></Placemark>
<Placemark><name>No coords</name></Placemark>
</Document></kml>`

describe('KML import', () => {
  it('parses valid placemarks and skips invalid ones', () => {
    const places = parseKmlPlaces(KML)
    assert.equal(places.length, 1)
    assert.deepEqual(places[0], { name: 'Beach', lat: 37.8, lng: -122.4, text: 'Sun & sand' })
  })

  it('returns [] for empty input', () => {
    assert.deepEqual(parseKmlPlaces(''), [])
    assert.deepEqual(parseKmlPlaces('<kml/>'), [])
  })
})

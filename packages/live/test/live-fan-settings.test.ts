import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  currentMonthKey,
  defaultFanSettings,
  findPack,
  isValidHandle,
  normalizeFanSettings,
  parseFanSettings
} from '../server/utils/live-fan-settings.ts'

describe('fan settings', () => {
  it('defaults are complete', () => {
    const settings = defaultFanSettings()
    assert.equal(settings.currency, 'USD')
    assert.ok(settings.tipAmounts.length > 0)
    assert.equal(settings.media.moderated, true)
    assert.equal(settings.content, '')
  })

  it('keeps markdown content and trims oversized bodies', () => {
    const settings = normalizeFanSettings({ content: '# Hello\n\n![photo](https://example.com/a.jpg)' })
    assert.equal(settings.content, '# Hello\n\n![photo](https://example.com/a.jpg)')
    assert.equal(normalizeFanSettings({ content: 42 }).content, '')
  })

  it('normalizes hostile input to safe defaults', () => {
    const settings = normalizeFanSettings({ currency: 'xx', tipAmounts: [-5, 'nope', 250, 250], accent: 'red', media: { priceCents: -1 } })
    assert.equal(settings.currency, 'USD')
    assert.deepEqual(settings.tipAmounts, [250])
    assert.equal(settings.accent, '#f59e0b')
    assert.equal(settings.media.priceCents, 1000)
  })

  it('parses stored JSON and falls back on corruption', () => {
    assert.equal(parseFanSettings('not json').currency, 'USD')
    assert.equal(parseFanSettings(JSON.stringify({ currency: 'EUR' })).currency, 'EUR')
    assert.equal(parseFanSettings(null).currency, 'USD')
  })

  it('validates handles', () => {
    assert.equal(isValidHandle('my-streamer'), true)
    assert.equal(isValidHandle('UPPER'), false)
    assert.equal(isValidHandle('a'), false)
  })

  it('month key is UTC YYYY-MM', () => {
    assert.equal(currentMonthKey(new Date('2026-12-30T23:00:00Z')), '2026-12')
  })

  it('keeps a valid location and defaults to null', () => {
    assert.equal(defaultFanSettings().location, null)
    const located = normalizeFanSettings({ location: { lat: 52.52, lng: '13.40', label: 'Berlin, DE' } })
    assert.deepEqual(located.location, { lat: 52.52, lng: 13.4, label: 'Berlin, DE' })
    assert.equal(normalizeFanSettings({}).location, null)
  })

  it('drops out-of-range or non-numeric locations', () => {
    assert.equal(normalizeFanSettings({ location: { lat: 91, lng: 0 } }).location, null)
    assert.equal(normalizeFanSettings({ location: { lat: 0, lng: -181 } }).location, null)
    assert.equal(normalizeFanSettings({ location: { lat: 'north', lng: 0 } }).location, null)
    assert.equal(normalizeFanSettings({ location: null }).location, null)
  })

  it('keeps any number of effects with title, description and previews', () => {
    const settings = normalizeFanSettings({
      effects: [
        {
          id: 'sparkles',
          label: 'Sparkles',
          description: 'Golden sparkles across the screen',
          priceCents: 200,
          imageUrl: 'https://cdn.example.com/sparkles.png',
          videoUrl: 'https://www.youtube.com/watch?v=abc123'
        },
        {
          id: 'confetti',
          label: 'Confetti',
          description: 'Big confetti burst',
          priceCents: 500,
          imageUrl: '/api/v1/assets/asset-1/file',
          videoUrl: 'https://cdn.example.com/confetti.mp4'
        },
        { id: 'no-preview', label: 'Fireworks', priceCents: 900 }
      ]
    })
    assert.equal(settings.effects.length, 3)
    assert.deepEqual(settings.effects[0], {
      id: 'sparkles',
      label: 'Sparkles',
      description: 'Golden sparkles across the screen',
      priceCents: 200,
      kind: 'overlay',
      imageUrl: 'https://cdn.example.com/sparkles.png',
      videoUrl: 'https://www.youtube.com/watch?v=abc123',
      audioUrl: null
    })
    assert.deepEqual(settings.effects[1], {
      id: 'confetti',
      label: 'Confetti',
      description: 'Big confetti burst',
      priceCents: 500,
      kind: 'overlay',
      imageUrl: '/api/v1/assets/asset-1/file',
      videoUrl: 'https://cdn.example.com/confetti.mp4',
      audioUrl: null
    })
    assert.equal(settings.effects[2]!.description, '')
    assert.equal(settings.effects[2]!.imageUrl, null)
    assert.equal(settings.effects[2]!.videoUrl, null)
    assert.equal(settings.effects[2]!.kind, 'overlay')
    assert.equal(settings.effects[2]!.audioUrl, null)
  })

  it('rejects unsafe effect preview URLs and invalid prices', () => {
    const settings = normalizeFanSettings({
      effects: [
        { id: 'bad', label: 'Bad', priceCents: 100, imageUrl: 'javascript:alert(1)', videoUrl: 'data:video/mp4;x' },
        { id: 'relative-video', label: 'Rel', priceCents: 100, imageUrl: '//evil.example/a.png', videoUrl: '/local.mp4' },
        { id: 'free', label: 'Free', priceCents: 0 }
      ]
    })
    assert.equal(settings.effects.length, 2)
    assert.equal(settings.effects[0]!.imageUrl, null)
    assert.equal(settings.effects[0]!.videoUrl, null)
    assert.equal(settings.effects[1]!.imageUrl, null)
    assert.equal(settings.effects[1]!.videoUrl, null)
  })

  it('validates effect kind and audioUrl for sound effects', () => {
    const settings = normalizeFanSettings({
      effects: [
        { id: 'airhorn', label: 'Airhorn', priceCents: 300, kind: 'sound', audioUrl: 'https://cdn.example.com/airhorn.mp3' },
        { id: 'boo', label: 'Boo', priceCents: 300, kind: 'sound', audioUrl: '/api/v1/assets/asset-2/file' },
        { id: 'bogus', label: 'Bogus', priceCents: 300, kind: 'video', audioUrl: 'javascript:alert(1)' },
        { id: 'proto', label: 'Proto', priceCents: 300, kind: 'sound', audioUrl: '//evil.example/sound.mp3' },
        { id: 'data', label: 'Data', priceCents: 300, kind: 'sound', audioUrl: 'data:audio/mp3;base64,AAAA' },
        { id: 'legacy', label: 'Legacy', priceCents: 100 }
      ]
    })
    assert.equal(settings.effects.length, 6)
    assert.equal(settings.effects[0]!.kind, 'sound')
    assert.equal(settings.effects[0]!.audioUrl, 'https://cdn.example.com/airhorn.mp3')
    assert.equal(settings.effects[1]!.kind, 'sound')
    assert.equal(settings.effects[1]!.audioUrl, '/api/v1/assets/asset-2/file')
    assert.equal(settings.effects[2]!.kind, 'overlay')
    assert.equal(settings.effects[2]!.audioUrl, null)
    assert.equal(settings.effects[3]!.audioUrl, null)
    assert.equal(settings.effects[4]!.audioUrl, null)
    assert.equal(settings.effects[5]!.kind, 'overlay')
    assert.equal(settings.effects[5]!.audioUrl, null)
  })

  it('defaults effect packs and finds packs by id', () => {
    const settings = defaultFanSettings()
    assert.deepEqual(settings.effectPacks, [
      { id: 'pack-5', label: '5 sends', quantity: 5, priceCents: 500 },
      { id: 'pack-10', label: '10 sends', quantity: 10, priceCents: 500 }
    ])
    assert.deepEqual(findPack(settings, 'pack-10'), { id: 'pack-10', label: '10 sends', quantity: 10, priceCents: 500 })
    assert.equal(findPack(settings, 'missing'), undefined)
    assert.deepEqual(normalizeFanSettings({}).effectPacks, settings.effectPacks)
    assert.deepEqual(normalizeFanSettings({ effectPacks: 'nope' }).effectPacks, settings.effectPacks)
  })

  it('normalizes effect packs, drops invalid entries, preserves order and allows empty', () => {
    const settings = normalizeFanSettings({
      effectPacks: [
        { id: 'custom', label: '  ', quantity: 3, priceCents: 250 },
        { id: '', label: 'Bad', quantity: 5, priceCents: 100 },
        { id: 'zero', label: 'Zero', quantity: 0, priceCents: 100 },
        { id: 'too-many', label: 'Huge', quantity: 101, priceCents: 100 },
        { id: 'free', label: 'Free', quantity: 5, priceCents: 0 },
        { id: 'fraction', label: 'Frac', quantity: 1.5, priceCents: 100 },
        { id: 'long-label', label: 'x'.repeat(80), quantity: 20, priceCents: 1500 },
        { id: 'pack-5', label: '5 sends', quantity: 5, priceCents: 500 }
      ]
    })
    assert.deepEqual(settings.effectPacks, [
      { id: 'custom', label: '3 sends', quantity: 3, priceCents: 250 },
      { id: 'long-label', label: 'x'.repeat(60), quantity: 20, priceCents: 1500 },
      { id: 'pack-5', label: '5 sends', quantity: 5, priceCents: 500 }
    ])
    assert.deepEqual(normalizeFanSettings({ effectPacks: [] }).effectPacks, [])
  })
})

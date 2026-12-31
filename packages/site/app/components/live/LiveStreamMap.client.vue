<script setup lang="ts">
/**
 * Real OpenStreetMap/Leaflet map for livestream pages.
 *
 * Leaflet is imported dynamically inside `onMounted`, so SSR never touches
 * `window`. Markers are circle markers (live ones red + halo, offline gray or
 * the streamer accent) with DOM popups that link to the fan page.
 */
import type * as Leaflet from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { platformLabel } from '~/utils/live-format'

interface LiveMapMarker {
  id: string
  lat: number
  lng: number
  label: string
  subtitle?: string
  href?: string
  color?: string
  live?: boolean
  image?: string
  initial?: string
  platforms?: string[]
  /** 'stream' renders a past-broadcast pin (blue) with its watch/recording links. */
  kind?: 'streamer' | 'stream'
  links?: Array<{ label: string, href: string }>
}

const props = withDefaults(defineProps<{
  markers: LiveMapMarker[]
  height?: string
  fit?: boolean
  zoom?: number
  emptyText?: string
  /** 'avatar' renders rounded photo/initial pins; 'dot' keeps the circle markers. */
  markerStyle?: 'dot' | 'avatar'
  bare?: boolean
}>(), {
  height: '440px',
  fit: true,
  zoom: 12,
  emptyText: 'No streamers with a location yet.',
  markerStyle: 'dot',
  bare: false,
})

const container = ref<HTMLDivElement | null>(null)
const ready = ref(false)
let L: typeof Leaflet | null = null
let map: Leaflet.Map | null = null
let layer: Leaflet.LayerGroup | null = null
let resizeObserver: ResizeObserver | null = null
let layoutTimer: number | null = null

const validMarkers = computed(() => (props.markers ?? []).filter(marker =>
  Number.isFinite(Number(marker.lat))
  && Number.isFinite(Number(marker.lng))
  && Math.abs(Number(marker.lat)) <= 90
  && Math.abs(Number(marker.lng)) <= 180,
))

function markerColor(marker: LiveMapMarker): string {
  if (marker.color && /^#[0-9a-fA-F]{3,8}$/.test(marker.color)) return marker.color
  if (marker.kind === 'stream') return '#2563eb'
  return marker.live ? '#dc2626' : '#64748b'
}

function avatarInitial(marker: LiveMapMarker): string {
  const source = marker.initial || marker.label.replace(/^@/, '')
  return (source.slice(0, 1) || '?').toUpperCase()
}

function buildAvatarIcon(marker: LiveMapMarker): HTMLElement {
  const color = markerColor(marker)
  const wrap = document.createElement('div')
  wrap.style.position = 'relative'
  wrap.style.width = '44px'
  wrap.style.height = '44px'
  wrap.style.display = 'flex'
  wrap.style.alignItems = 'center'
  wrap.style.justifyContent = 'center'

  if (marker.live) {
    const halo = document.createElement('span')
    halo.style.position = 'absolute'
    halo.style.inset = '0'
    halo.style.borderRadius = '999px'
    halo.style.background = '#dc2626'
    halo.style.opacity = '0.22'
    wrap.appendChild(halo)
  }

  const bubble = document.createElement('div')
  bubble.style.position = 'relative'
  bubble.style.width = '36px'
  bubble.style.height = '36px'
  bubble.style.borderRadius = '999px'
  bubble.style.border = '3px solid #ffffff'
  bubble.style.boxShadow = '0 4px 12px rgba(15, 23, 42, 0.28)'
  bubble.style.overflow = 'hidden'
  bubble.style.background = color
  bubble.style.display = 'flex'
  bubble.style.alignItems = 'center'
  bubble.style.justifyContent = 'center'
  bubble.style.color = '#ffffff'
  bubble.style.fontSize = '14px'
  bubble.style.fontWeight = '700'
  bubble.style.fontFamily = 'Inter, ui-sans-serif, system-ui, sans-serif'

  if (marker.image) {
    const img = document.createElement('img')
    img.src = marker.image
    img.alt = marker.label
    img.loading = 'lazy'
    img.style.width = '100%'
    img.style.height = '100%'
    img.style.objectFit = 'cover'
    img.onerror = () => {
      img.remove()
      bubble.textContent = avatarInitial(marker)
    }
    bubble.appendChild(img)
  }
  else {
    bubble.textContent = avatarInitial(marker)
  }
  wrap.appendChild(bubble)
  return wrap
}

function buildPopup(marker: LiveMapMarker): HTMLElement {
  const root = document.createElement('div')
  root.style.minWidth = '180px'
  root.style.maxWidth = '240px'
  root.style.fontFamily = 'Inter, ui-sans-serif, system-ui, sans-serif'

  if (marker.image) {
    const img = document.createElement('img')
    img.src = marker.image
    img.alt = marker.label
    img.loading = 'lazy'
    img.style.width = '100%'
    img.style.height = '96px'
    img.style.objectFit = 'cover'
    img.style.borderRadius = '10px'
    img.style.marginBottom = '8px'
    root.appendChild(img)
  }
  else if (marker.initial) {
    const avatar = document.createElement('div')
    avatar.textContent = avatarInitial(marker)
    avatar.style.width = '36px'
    avatar.style.height = '36px'
    avatar.style.borderRadius = '999px'
    avatar.style.marginBottom = '8px'
    avatar.style.display = 'flex'
    avatar.style.alignItems = 'center'
    avatar.style.justifyContent = 'center'
    avatar.style.background = markerColor(marker)
    avatar.style.color = '#ffffff'
    avatar.style.fontSize = '14px'
    avatar.style.fontWeight = '700'
    root.appendChild(avatar)
  }

  const title = document.createElement(marker.href ? 'a' : 'strong')
  title.textContent = marker.label
  title.style.display = 'inline-block'
  title.style.fontSize = '14px'
  title.style.fontWeight = '700'
  title.style.color = markerColor(marker)
  title.style.textDecoration = 'none'
  if (marker.href) title.setAttribute('href', marker.href)
  root.appendChild(title)

  if (marker.live) {
    const badge = document.createElement('span')
    badge.textContent = 'LIVE'
    badge.style.display = 'inline-block'
    badge.style.marginLeft = '6px'
    badge.style.padding = '1px 6px'
    badge.style.borderRadius = '999px'
    badge.style.background = '#dc2626'
    badge.style.color = '#fff'
    badge.style.fontSize = '10px'
    badge.style.fontWeight = '700'
    root.appendChild(badge)
  }

  if (marker.subtitle) {
    const text = document.createElement('div')
    text.textContent = marker.subtitle
    text.style.marginTop = '5px'
    text.style.fontSize = '12px'
    text.style.lineHeight = '1.35'
    text.style.color = '#475569'
    root.appendChild(text)
  }

  const platforms = (marker.platforms ?? []).filter(Boolean)
  if (platforms.length) {
    const row = document.createElement('div')
    row.style.display = 'flex'
    row.style.flexWrap = 'wrap'
    row.style.gap = '4px'
    row.style.marginTop = '6px'
    for (const platform of platforms) {
      const badge = document.createElement('span')
      badge.textContent = platformLabel(platform)
      badge.style.padding = '1px 6px'
      badge.style.borderRadius = '999px'
      badge.style.background = '#f1f5f9'
      badge.style.color = '#334155'
      badge.style.fontSize = '10px'
      badge.style.fontWeight = '600'
      row.appendChild(badge)
    }
    root.appendChild(row)
  }

  const links = (marker.links ?? []).filter(link =>
    typeof link.href === 'string'
    && (/^https?:\/\//i.test(link.href) || link.href.startsWith('/'))
  )
  if (links.length) {
    const row = document.createElement('div')
    row.style.display = 'flex'
    row.style.flexWrap = 'wrap'
    row.style.gap = '8px'
    row.style.marginTop = '8px'
    for (const link of links) {
      const anchor = document.createElement('a')
      anchor.href = link.href
      anchor.textContent = link.label
      anchor.style.fontSize = '12px'
      anchor.style.fontWeight = '600'
      anchor.style.color = '#2563eb'
      anchor.style.textDecoration = 'underline'
      if (/^https?:\/\//i.test(link.href)) {
        anchor.target = '_blank'
        anchor.rel = 'noopener noreferrer'
      }
      row.appendChild(anchor)
    }
    root.appendChild(row)
  }

  return root
}

function renderMarkers() {
  if (!L || !map || !layer) return
  layer.clearLayers()
  for (const marker of validMarkers.value) {
    const color = markerColor(marker)
    const point: [number, number] = [Number(marker.lat), Number(marker.lng)]
    if (props.markerStyle === 'avatar') {
      const icon = L.divIcon({
        html: buildAvatarIcon(marker),
        className: 'live-avatar-pin',
        iconSize: [44, 44],
        iconAnchor: [22, 22],
        popupAnchor: [0, -24],
      })
      L.marker(point, { icon, zIndexOffset: marker.live ? 500 : 0 })
        .bindPopup(buildPopup(marker))
        .addTo(layer)
      continue
    }
    if (marker.live) {
      L.circleMarker(point, {
        radius: 18,
        color,
        weight: 1,
        opacity: 0.35,
        fillColor: color,
        fillOpacity: 0.12,
        interactive: false,
      }).addTo(layer)
    }
    L.circleMarker(point, {
      radius: marker.live ? 10 : 8,
      color: '#ffffff',
      weight: 2,
      fillColor: color,
      fillOpacity: 0.95,
    })
      .bindPopup(buildPopup(marker))
      .addTo(layer)
  }

  const count = validMarkers.value.length
  if (count === 1) {
    const only = validMarkers.value[0]!
    map.setView([Number(only.lat), Number(only.lng)], props.zoom)
  } else if (count > 1 && props.fit) {
    const bounds = L.latLngBounds(validMarkers.value.map(m => [Number(m.lat), Number(m.lng)] as [number, number]))
    map.fitBounds(bounds, { padding: [40, 40], maxZoom: 10 })
  } else if (count === 0) {
    map.setView([24, 10], 2)
  }
}

onMounted(async () => {
  if (!container.value) return
  const mod = await import('leaflet')
  L = ((mod as { default?: typeof Leaflet }).default ?? mod) as typeof Leaflet
  if (!container.value) return
  map = L.map(container.value, {
    zoomControl: true,
    attributionControl: true,
    scrollWheelZoom: false,
    worldCopyJump: true,
  })
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
  }).addTo(map)
  layer = L.layerGroup().addTo(map)
  ready.value = true
  renderMarkers()
  // The container may still have zero height on the first tick (for example in
  // a full-height flex pane). Re-center once real layout exists so `fitBounds`
  // includes every marker.
  layoutTimer = window.setTimeout(() => {
    layoutTimer = null
    map?.invalidateSize()
    if (props.fit && validMarkers.value.length > 0) renderMarkers()
  }, 250)
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      map?.invalidateSize()
    })
    resizeObserver.observe(container.value)
  }
})

watch(() => props.markers, renderMarkers, { deep: true })
watch(() => props.fit, renderMarkers)
watch(() => props.markerStyle, renderMarkers)

function invalidateSize() {
  map?.invalidateSize()
}

function fitAll() {
  renderMarkers()
}

defineExpose({ invalidateSize, fitAll })

onBeforeUnmount(() => {
  if (layoutTimer !== null) window.clearTimeout(layoutTimer)
  layoutTimer = null
  resizeObserver?.disconnect()
  resizeObserver = null
  map?.remove()
  map = null
  layer = null
  L = null
})
</script>

<template>
  <div
    class="relative overflow-hidden bg-muted/30"
    :class="bare ? '' : 'rounded-2xl border border-default'"
    :style="{ height }"
  >
    <div ref="container" class="h-full w-full" data-testid="live-stream-map" />
    <div
      v-if="ready && validMarkers.length === 0"
      class="pointer-events-none absolute inset-0 flex items-center justify-center bg-default/75 p-4 text-center text-sm text-muted"
    >
      {{ emptyText }}
    </div>
    <div
      v-if="ready"
      class="pointer-events-none absolute right-3 top-3 z-[500] flex items-center gap-3 rounded-full border border-default bg-default/90 px-3 py-1 text-[11px] shadow-sm backdrop-blur"
    >
      <span class="flex items-center gap-1"><span class="size-2 rounded-full bg-red-500" /> Live</span>
      <span class="flex items-center gap-1"><span class="size-2 rounded-full bg-slate-400" /> Offline</span>
      <span class="flex items-center gap-1"><span class="size-2 rounded-full bg-blue-600" /> Past stream</span>
    </div>
  </div>
</template>

<style scoped>
:deep(.leaflet-container) {
  background: #e6edf1;
  font-family: inherit;
  z-index: 0;
}
:deep(.leaflet-popup-content) {
  margin: 10px 12px;
}
:deep(.live-avatar-pin) {
  background: transparent;
  border: 0;
}
:deep(.leaflet-control-zoom a) {
  width: 40px;
  height: 40px;
  line-height: 40px;
  font-size: 20px;
}
</style>

#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const ENTRY = join(ROOT, 'packages/site/.output/server/index.mjs')
const SERVER_DIR = join(ROOT, 'packages/site/.output/server')
const BOOT_WINDOW_MS = 10_000
const STATIC_IMPORT_RE = /^[ \t]*(?:import|export)\s+(?:type\s+)?(?:[^;\n]*?\s+from\s+)?["']([^"'\n]+)["']/gm
const BUILTINS = new Set(builtinModules)

if (!existsSync(ENTRY)) {
  console.error(`[check-output] missing ${ENTRY} — run \`pnpm site:build\` first`)
  process.exit(1)
}

function listServerFiles(dir, files = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) listServerFiles(full, files)
    else if (entry.name.endsWith('.mjs') || entry.name.endsWith('.js')) files.push(full)
  }
  return files
}

function packageName(specifier) {
  const parts = specifier.split('/')
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
}

function isExternalSpecifier(specifier) {
  if (specifier.startsWith('.')) return false
  return /^(?:@[a-z0-9_.-]+\/)?[a-z0-9_.-]+(?:\/.*)?$/i.test(specifier) && !BUILTINS.has(specifier)
}

function packageIsTraced(name) {
  if (existsSync(join(SERVER_DIR, 'node_modules', name, 'package.json'))) return true
  const nf3 = join(SERVER_DIR, 'node_modules', '.nf3')
  if (!existsSync(nf3)) return false
  return readdirSync(nf3).some(entry => entry.startsWith(`${name.replace('/', '+')}@`))
}

function findUntracedStaticImports() {
  const untraced = new Map()
  for (const file of listServerFiles(SERVER_DIR)) {
    const source = readFileSync(file, 'utf8')
    for (const match of source.matchAll(STATIC_IMPORT_RE)) {
      const specifier = match[1]
      if (!isExternalSpecifier(specifier)) continue
      const name = packageName(specifier)
      if (packageIsTraced(name)) continue
      if (!untraced.has(name)) untraced.set(name, relative(SERVER_DIR, file))
    }
  }
  return untraced
}

const untraced = findUntracedStaticImports()
if (untraced.size > 0) {
  console.error('[check-output] bare external imports missing from .output/server/node_modules:')
  for (const [name, file] of [...untraced].sort()) console.error(`  - ${name} (imported from ${file})`)
  console.error('[check-output] add the package to nitro.traceDeps or remove the external import.')
  process.exit(1)
}

const child = spawn(process.execPath, [ENTRY], {
  env: {
    ...process.env,
    NODE_ENV: 'production',
    PORT: '4311',
    NITRO_PORT: '4311',
    HOST: '127.0.0.1',
  },
  stdio: ['ignore', 'ignore', 'pipe'],
})

let stderr = ''
child.stderr.on('data', (chunk) => {
  stderr += String(chunk)
})

let settled = false
function finish(code, message) {
  if (settled) return
  settled = true
  clearTimeout(timer)
  child.kill('SIGKILL')
  if (message) console.error(message)
  process.exit(code)
}

const timer = setTimeout(() => finish(0), BOOT_WINDOW_MS)

child.on('exit', () => {
  if (/ERR_MODULE_NOT_FOUND|Cannot find module/.test(stderr)) {
    const missing = stderr.match(/Cannot find (?:module|package) '([^']+)'/)?.[1] ?? 'unknown specifier'
    finish(1, [
      `[check-output] missing external module: ${missing}`,
      '[check-output] Nitro traced a package that does not contain the file the',
      '[check-output] runtime entry imports (usually two versions of the same',
      '[check-output] package in the graph, or a native binding staged later).',
      '',
      stderr.trim(),
    ].join('\n'))
    return
  }
  finish(0)
})

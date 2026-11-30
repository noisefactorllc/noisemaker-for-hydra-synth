import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const TRACKED_BUNDLES = [
  'dist/hydra-synth.esm.js',
  'dist/hydra-synth.esm.min.js',
  'dist/hydra-synth.js',
  'dist/hydra-synth.min.js'
]

test('committed dist bundles match scripts/build.mjs output', () => {
  const before = new Map(
    TRACKED_BUNDLES.map(file => [file, existsSync(file) ? readFileSync(file) : null])
  )

  const stale = []
  try {
    execFileSync('node', ['scripts/build.mjs'], {
      cwd: process.cwd(),
      stdio: 'pipe'
    })

    for (const file of TRACKED_BUNDLES) {
      const committed = before.get(file)
      const rebuilt = readFileSync(file)
      if (!committed || !committed.equals(rebuilt)) {
        stale.push(file)
      }
    }
  } finally {
    for (const file of TRACKED_BUNDLES) {
      const original = before.get(file)
      const current = existsSync(file) ? readFileSync(file) : null
      if (original === null) {
        if (current !== null) unlinkSync(file)
      } else if (!current || !current.equals(original)) {
        writeFileSync(file, original)
      }
    }
  }

  assert.deepEqual(
    stale,
    [],
    `Tracked bundle(s) out of date with src/: ${stale.join(', ')}. Run \`npm run build\`.`
  )
})

test('browser bundle exposes HydraEffects without a Hydra renderer global', () => {
  const source = readFileSync('dist/hydra-synth.js', 'utf8')
  const context = { console }
  context.window = context
  vm.runInNewContext(source, context)

  assert.equal(typeof context.HydraEffects?.registerHydraEffects, 'function')
  assert.equal('Hydra' in context, false)
})

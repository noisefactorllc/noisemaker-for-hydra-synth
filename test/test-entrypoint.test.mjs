import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
// Split module stems so scripts/test's substring match for those targets does
// not also select this entrypoint test itself.
const LOAD_TEST = `test/${'load'}-${'engine'}.test.mjs`
const DEAD_RUNTIME_TEST = `test/${'no-dead'}-${'runtime'}.test.mjs`

function runEntrypoint(env) {
  const childEnv = { ...process.env, ...env }
  delete childEnv.NODE_TEST_CONTEXT
  return spawnSync(process.execPath, ['scripts/test'], {
    cwd: ROOT,
    env: childEnv,
    encoding: 'utf8'
  })
}

test('scripts/test shards round-robin over selected unit modules regardless of full-list parity', () => {
  // Both modules sit at odd indices in the sorted test/ listing; sharding over
  // the selected list must assign one module to shard 0 and one to shard 1.
  const changed = `${LOAD_TEST}\n${DEAD_RUNTIME_TEST}`
  const shard0 = runEntrypoint({
    NM_CHANGED_FILES: changed,
    NM_SHARD_COUNT: '2',
    NM_SHARD_INDEX: '0'
  })
  const shard1 = runEntrypoint({
    NM_CHANGED_FILES: changed,
    NM_SHARD_COUNT: '2',
    NM_SHARD_INDEX: '1'
  })

  assert.equal(shard0.status, 0, shard0.stderr)
  assert.equal(shard1.status, 0, shard1.stderr)
  assert.match(shard0.stdout, /NM_CHANGED_FILES: 1 of \d+ unit modules, rendered sweep not selected/)
  assert.match(shard1.stdout, /NM_CHANGED_FILES: 1 of \d+ unit modules, rendered sweep not selected/)
  assert.match(shard0.stdout, /loadEngine rejects concurrent mismatched CDN/)
  assert.match(shard1.stdout, /contains no unreachable legacy Hydra runtime/)
})

test('scripts/test fails closed when a shard slice selects no unit module', () => {
  const result = runEntrypoint({
    NM_CHANGED_FILES: LOAD_TEST,
    NM_SHARD_COUNT: '2',
    NM_SHARD_INDEX: '1'
  })

  assert.notEqual(result.status, 0, 'empty shard slice must exit non-zero')
  assert.match(result.stderr, /shard 1 of 2 selects no unit module of 1/)
})

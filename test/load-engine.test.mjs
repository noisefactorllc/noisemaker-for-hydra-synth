import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

test('loadEngine rejects concurrent mismatched CDN while sharing same-CDN in-flight promise', async () => {
  let resolveA
  const gateA = new Promise(resolve => { resolveA = resolve })
  globalThis.__loadEngineTestGateA = gateA

  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.startsWith('https://cdn-a.invalid/') || specifier.startsWith('https://cdn-b.invalid/')) {
        return { shortCircuit: true, url: `stub:${specifier}` }
      }
      return nextResolve(specifier, context)
    },
    load(url, context, nextLoad) {
      if (url === 'stub:https://cdn-a.invalid/noisemaker-shaders-core.esm.min.js') {
        return {
          shortCircuit: true,
          format: 'module',
          source: 'await globalThis.__loadEngineTestGateA; export const source = "cdnA"'
        }
      }
      if (url === 'stub:https://cdn-b.invalid/noisemaker-shaders-core.esm.min.js') {
        return {
          shortCircuit: true,
          format: 'module',
          source: 'export const source = "cdnB"'
        }
      }
      return nextLoad(url, context)
    }
  })

  try {
    const { loadEngine } = await import(`../src/engine/index.js?t=${Date.now()}`)

    const pA1 = loadEngine('https://cdn-a.invalid')
    const pA2 = loadEngine('https://cdn-a.invalid')
    const pB = loadEngine('https://cdn-b.invalid')

    // Release gateA on next tick so an unfixed base (where pB awaits gateA)
    // settles instead of deadlocking, while the fixed version rejects pB immediately.
    let bRejectedBeforeGate = false
    pB.catch(() => { bRejectedBeforeGate = true })
    await new Promise(resolve => setTimeout(resolve, 10))
    resolveA()

    const [rA1, rA2, rB] = await Promise.allSettled([pA1, pA2, pB])
    assert.equal(rA1.status, 'fulfilled')
    assert.equal(rA2.status, 'fulfilled')
    assert.equal(rA1.value, rA2.value, 'concurrent same-CDN calls must share the in-flight promise')
    assert.equal(rA1.value.source, 'cdnA')
    assert.equal(rB.status, 'rejected', 'concurrent mismatched-CDN call must reject')
    assert.match(rB.reason.message, /cannot reload from https:\/\/cdn-b\.invalid/)
    assert.equal(bRejectedBeforeGate, true, 'mismatched-CDN call must reject while initial load is still in flight')

    await assert.rejects(
      loadEngine('https://cdn-b.invalid'),
      /cannot reload from https:\/\/cdn-b\.invalid/,
      'subsequent loadEngine with a different CDN must still reject'
    )
  } finally {
    hooks.deregister()
    delete globalThis.__loadEngineTestGateA
  }
})

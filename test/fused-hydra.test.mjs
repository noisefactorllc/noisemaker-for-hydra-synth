import assert from 'node:assert/strict'
import test from 'node:test'

import {
  EFFECTS,
  buildHydraShaderOverrides,
  installHydraCompiler
} from '../src/engine/fuseHydraPlan.js'

function compiledPlan(chain, write = 'o0') {
  return {
    plans: [{
      chain: chain.concat({
        op: '_write',
        args: { tex: { kind: 'output', name: write } },
        from: chain.at(-1).temp,
        temp: chain.at(-1).temp + 1,
        builtin: true
      }),
      write: { kind: 'output', name: write }
    }]
  }
}

test('fuses coordinate effects into their upstream Hydra source', () => {
  const compiled = compiledPlan([
    {
      op: 'hydra.gradient',
      args: { speed: 0 },
      from: null,
      temp: 0
    },
    {
      op: 'hydra.rotate',
      args: { angle: 0.3, speed: 0 },
      from: 0,
      temp: 1
    }
  ])

  const result = buildHydraShaderOverrides(compiled)
  const shader = result.shaderOverrides[1].rotate.glsl

  assert.deepEqual(result.outputSurfaces, ['o0'])
  assert.match(shader, /return _hydra_node_0\(_hydra_rotate\(_st, 0\.3, 0\.0\)\);/)
  assert.match(shader, /fragColor = _hydra_node_1\(_st\);/)
})

test('element IDs preserve fused shader bytes and positional surface ownership', () => {
  const plain = compiledPlan([
    { op: 'hydra.gradient', args: { speed: 0 }, from: null, temp: 0 },
    { op: 'hydra.invert', args: { amount: 1 }, from: 0, temp: 1 }
  ])
  const tagged = structuredClone(plain)
  tagged.plans[0].chain.forEach((step, i) => { step.args._id = `element_${i}` })
  const expected = buildHydraShaderOverrides(plain)
  assert.ok(expected.shaderOverrides[1].invert.glsl)
  assert.deepEqual(expected.outputSurfaces, ['o0'])
  assert.deepEqual(buildHydraShaderOverrides(tagged), expected)
})

test('fuses effects targeting upper output surface boundary o7', () => {
  const compiled = compiledPlan([
    {
      op: 'hydra.gradient',
      args: { speed: 0 },
      from: null,
      temp: 0
    },
    {
      op: 'hydra.rotate',
      args: { angle: 0.3, speed: 0 },
      from: 0,
      temp: 1
    }
  ], 'o7')

  const result = buildHydraShaderOverrides(compiled)
  const shader = result.shaderOverrides[1].rotate.glsl

  assert.deepEqual(result.outputSurfaces, ['o7'])
  assert.match(shader, /return _hydra_node_0\(_hydra_rotate\(_st, 0\.3, 0\.0\)\);/)
  assert.match(shader, /fragColor = _hydra_node_1\(_st\);/)
})

test('ignores builtin pipeline steps when building shader overrides', () => {
  const compiled = {
    plans: [{
      chain: [
        {
          op: 'hydra.gradient',
          args: { speed: 0 },
          from: null,
          temp: 0
        },
        {
          op: 'hydra.rotate',
          args: { angle: 0.3, speed: 0 },
          from: 0,
          temp: 1
        },
        {
          op: 'runtime.pass',
          args: {},
          from: 1,
          temp: 2,
          builtin: true
        },
        {
          op: '_write',
          args: { tex: { kind: 'output', name: 'o0' } },
          from: 1,
          temp: 3,
          builtin: true
        }
      ],
      write: { kind: 'output', name: 'o0' }
    }]
  }

  const result = buildHydraShaderOverrides(compiled)
  const shader = result.shaderOverrides[1]?.rotate?.glsl

  assert.deepEqual(result.outputSurfaces, ['o0'])
  assert.ok(shader, 'Expected shader override for temp 1')
  assert.equal(result.shaderOverrides[2], undefined, 'Builtin step should not generate shader override')

  const builtinTerminalCompiled = {
    plans: [{
      chain: [
        {
          op: 'hydra.gradient',
          args: { speed: 0 },
          from: null,
          temp: 0
        },
        {
          op: 'hydra.rotate',
          args: { angle: 0.3, speed: 0 },
          from: 0,
          temp: 1,
          builtin: true
        },
        {
          op: '_write',
          args: { tex: { kind: 'output', name: 'o0' } },
          from: 1,
          temp: 2,
          builtin: true
        }
      ],
      write: { kind: 'output', name: 'o0' }
    }]
  }

  const builtinResult = buildHydraShaderOverrides(builtinTerminalCompiled)
  assert.deepEqual(builtinResult.outputSurfaces, [])
  assert.equal(builtinResult.shaderOverrides[1], undefined)
})

test('fuses nested Hydra inputs for combine-coordinate effects', () => {
  const compiled = compiledPlan([
    {
      op: 'hydra.gradient',
      args: { speed: 0 },
      from: null,
      temp: 0
    },
    {
      op: 'hydra.gradient',
      args: { speed: 0 },
      from: null,
      temp: 1
    },
    {
      op: 'hydra.modulate',
      args: { tex: { kind: 'temp', index: 1 }, amount: 0.1 },
      from: 0,
      temp: 2
    }
  ])

  const result = buildHydraShaderOverrides(compiled)
  const shader = result.shaderOverrides[2].modulate.glsl

  assert.match(
    shader,
    /return _hydra_node_0\(_hydra_modulate\(_st, _hydra_node_1\(_st\), 0\.1\)\);/
  )
})

test('does not override mixed Noisemaker and Hydra trees', () => {
  const compiled = compiledPlan([
    {
      op: 'synth.perlin',
      args: {},
      from: null,
      temp: 0
    },
    {
      op: 'hydra.brightness',
      args: { amount: 0.2 },
      from: 0,
      temp: 1
    }
  ])

  assert.deepEqual(buildHydraShaderOverrides(compiled), {
    shaderOverrides: {},
    outputSurfaces: ['o0']
  })
})

test('does not promote an external surface that Hydra only reads', () => {
  const compiled = compiledPlan([
    {
      op: 'hydra.src',
      args: { tex: { kind: 'output', name: 'o1' } },
      from: null,
      temp: 0
    }
  ])

  assert.deepEqual(buildHydraShaderOverrides(compiled), {
    shaderOverrides: {},
    outputSurfaces: ['o0'],
    retainSurfaces: ['o1']
  })
})

test('preserves an output when Hydra reads its previous contents', () => {
  const compiled = compiledPlan([
    {
      op: 'hydra.prev',
      args: {},
      from: null,
      temp: 0
    }
  ])

  const result = buildHydraShaderOverrides(compiled)

  assert.deepEqual(result.outputSurfaces, ['o0'])
  assert.deepEqual(result.preserveSurfaces, ['o0'])
  assert.ok(result.shaderOverrides[0].prev)
})

test('preserves an output when Hydra samples that same external surface', () => {
  const compiled = compiledPlan([
    {
      op: 'hydra.src',
      args: { tex: { kind: 'output', name: 'o0' } },
      from: null,
      temp: 0
    }
  ])

  assert.deepEqual(buildHydraShaderOverrides(compiled), {
    shaderOverrides: {},
    outputSurfaces: ['o0'],
    preserveSurfaces: ['o0'],
    retainSurfaces: ['o0']
  })
})

test('retains a previously promoted surface read by a native plan', () => {
  const compiled = compiledPlan([
    {
      op: '_read',
      args: { tex: { kind: 'output', name: 'o1' } },
      from: null,
      temp: 0,
      builtin: true
    }
  ])

  assert.deepEqual(buildHydraShaderOverrides(compiled), {
    shaderOverrides: {},
    outputSurfaces: [],
    retainSurfaces: ['o1']
  })
})

test('promotes the write target of a native plan that consumes a Hydra-promoted surface', () => {
  const compiled = compiledPlan([
    {
      op: '_read',
      args: { tex: { kind: 'output', name: 'o1' } },
      from: null,
      temp: 0,
      builtin: true
    }
  ])

  const result = buildHydraShaderOverrides(compiled, new Map([['o1', {}]]))
  assert.deepEqual(result.shaderOverrides, {})
  assert.deepEqual(result.outputSurfaces, ['o0'])
  assert.equal(result.preserveSurfaces, undefined, 'an unread promoted write target o0 must not be preserved')
  assert.deepEqual(result.retainSurfaces, ['o1'])
})

test('does not promote the write target of a native plan without Hydra-promoted inputs', () => {
  const compiled = compiledPlan([
    {
      op: '_read',
      args: { tex: { kind: 'output', name: 'o1' } },
      from: null,
      temp: 0,
      builtin: true
    }
  ])

  const result = buildHydraShaderOverrides(compiled, new Map())
  assert.deepEqual(result.outputSurfaces, [])
  assert.equal(result.preserveSurfaces, undefined)
  assert.deepEqual(result.retainSurfaces, ['o1'])
})

test('retains native surface arguments even when the final node is not Hydra', () => {
  const compiled = compiledPlan([
    {
      op: 'filter.example',
      args: { tex: { kind: 'output', name: 'o1' } },
      from: null,
      temp: 0
    }
  ])

  assert.deepEqual(buildHydraShaderOverrides(compiled), {
    shaderOverrides: {},
    outputSurfaces: [],
    retainSurfaces: ['o1']
  })
})

test('preserves implicit prev feedback when the final node is native', () => {
  const compiled = compiledPlan([
    {
      op: 'hydra.prev',
      args: {},
      from: null,
      temp: 0
    },
    {
      op: 'filter.example',
      args: {},
      from: 0,
      temp: 1
    }
  ])

  assert.deepEqual(buildHydraShaderOverrides(compiled), {
    shaderOverrides: {},
    outputSurfaces: [],
    preserveSurfaces: ['o0'],
    retainSurfaces: ['o0']
  })
})

test('binds animated parameters into a fused shader without sampling passes', () => {
  const oscillator = {
    type: 'Oscillator',
    oscType: 0,
    min: 0.2,
    max: 0.4,
    speed: 1,
    offset: 0,
    seed: 1
  }
  const compiled = compiledPlan([
    {
      op: 'hydra.gradient',
      args: { speed: 0 },
      from: null,
      temp: 0
    },
    {
      op: 'hydra.rotate',
      args: { angle: oscillator, speed: 0 },
      from: 0,
      temp: 1
    }
  ])

  const result = buildHydraShaderOverrides(compiled)
  const shader = result.shaderOverrides[1].rotate.glsl

  assert.match(shader, /uniform float hydra_1_angle;/)
  assert.match(shader, /_hydra_rotate\(_st, hydra_1_angle, 0\.0\)/)
  assert.deepEqual(result.uniformBindings[1].hydra_1_angle, {
    value: oscillator,
    min: 0,
    max: 100
  })
})

test('binds dynamic Audio parameters into a fused shader without sampling passes', () => {
  const audio = {
    type: 'Audio',
    channel: 1,
    scale: 2.0
  }
  const compiled = compiledPlan([
    {
      op: 'hydra.gradient',
      args: { speed: 0 },
      from: null,
      temp: 0
    },
    {
      op: 'hydra.rotate',
      args: { angle: audio, speed: 0 },
      from: 0,
      temp: 1
    }
  ])

  const result = buildHydraShaderOverrides(compiled)
  const shader = result.shaderOverrides[1].rotate.glsl

  assert.match(shader, /uniform float hydra_1_angle;/)
  assert.match(shader, /_hydra_rotate\(_st, hydra_1_angle, 0\.0\)/)
  assert.deepEqual(result.uniformBindings[1].hydra_1_angle, {
    value: audio,
    min: 0,
    max: 100
  })
})

test('binds dynamic Midi parameters into a fused shader without sampling passes', () => {
  const midi = {
    type: 'Midi',
    channel: 1,
    cc: 14
  }
  const compiled = compiledPlan([
    {
      op: 'hydra.gradient',
      args: { speed: 0 },
      from: null,
      temp: 0
    },
    {
      op: 'hydra.rotate',
      args: { angle: midi, speed: 0 },
      from: 0,
      temp: 1
    }
  ])

  const result = buildHydraShaderOverrides(compiled)
  const shader = result.shaderOverrides[1].rotate.glsl

  assert.match(shader, /uniform float hydra_1_angle;/)
  assert.match(shader, /_hydra_rotate\(_st, hydra_1_angle, 0\.0\)/)
  assert.deepEqual(result.uniformBindings[1].hydra_1_angle, {
    value: midi,
    min: 0,
    max: 100
  })
})

test('does not reconcile a newer pipeline after a stale compile returns null', async () => {
  const replacement = {
    graph: { textures: new Map() },
    backend: { textures: new Map() },
    surfaces: new Map()
  }

  class CanvasRenderer {
    constructor() {
      this.pipeline = null
    }

    async compile() {
      this.pipeline = replacement
      return null
    }
  }

  const engine = {
    CanvasRenderer,
    compile() {
      return compiledPlan([{
        op: 'hydra.gradient',
        args: { speed: 0 },
        from: null,
        temp: 0
      }])
    }
  }
  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  assert.equal(await renderer.compile('stale Hydra source'), null)
  assert.equal(renderer.pipeline, replacement)
  assert.deepEqual([...replacement.graph.textures], [])
})

test('installs Hydra overrides and restores native Noisemaker surface precision', async () => {
  const oscillator = {
    type: 'Oscillator',
    oscType: 0,
    min: 0.2,
    max: 0.4,
    speed: 1,
    offset: 0,
    seed: 1
  }
  const hydra = compiledPlan([
    {
      op: 'hydra.gradient',
      args: { speed: 0 },
      from: null,
      temp: 0
    },
    {
      op: 'hydra.brightness',
      args: { amount: oscillator },
      from: 0,
      temp: 1
    }
  ])
  const native = compiledPlan([
    {
      op: 'synth.perlin',
      args: {},
      from: null,
      temp: 0
    }
  ])
  let compiled = hydra

  class CanvasRenderer {
    constructor() {
      const textures = new Map([
        ['global_o0_read', { format: 'rgba16f', width: 1, height: 1, value: null }],
        ['global_o0_write', { format: 'rgba16f', width: 1, height: 1, value: null }]
      ])
      this.pipeline = {
        graph: {
          textures: new Map(),
          passes: [{
            nodeId: 'node_1',
            uniforms: {},
            uniformSpecs: {}
          }]
        },
        backend: {
          textures,
          createTexture(name, spec) {
            textures.set(name, {
              format: spec.format,
              width: spec.width,
              height: spec.height,
              value: null
            })
          },
          copyTexture(source, target) {
            textures.get(target).value = textures.get(source).value
          },
          destroyTexture(name) { textures.delete(name) }
        },
        surfaces: new Map([
          ['o0', { read: 'global_o0_read', write: 'global_o0_write' }]
        ]),
        createSurfaces() {
          const format = this.graph.textures.get('global_o0')?.format || 'rgba16f'
          this.backend.createTexture('global_o0_read', {
            format,
            width: 1,
            height: 1
          })
          this.backend.createTexture('global_o0_write', {
            format,
            width: 1,
            height: 1
          })
          this.surfaces.set('o0', {
            read: 'global_o0_read',
            write: 'global_o0_write'
          })
        }
      }
      this.calls = []
    }

    async compile(source, options) {
      this.calls.push([source, options])
      return this.pipeline
    }
  }

  const engine = {
    CanvasRenderer,
    compile() { return compiled }
  }
  installHydraCompiler(engine)
  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  await renderer.compile('hydra source')
  assert.ok(renderer.calls[0][1].shaderOverrides[1].brightness)
  assert.equal(renderer.pipeline.backend.textures.get('global_o0_read').format, 'rgba8')
  assert.equal(
    renderer.pipeline.graph.passes[0].uniforms.hydra_1_amount,
    oscillator
  )
  assert.deepEqual(
    renderer.pipeline.graph.passes[0].uniformSpecs.hydra_1_amount,
    { min: 0, max: 100 }
  )

  renderer.pipeline.backend.textures.get('global_o0_read').value = 'hydra frame'
  compiled = compiledPlan([
    {
      op: 'hydra.prev',
      args: {},
      from: null,
      temp: 0
    },
    {
      op: 'filter.example',
      args: {},
      from: 0,
      temp: 1
    }
  ])
  await renderer.compile('mixed prev with native final node')
  assert.equal(renderer.pipeline.backend.textures.get('global_o0_read').format, 'rgba8')
  assert.equal(renderer.pipeline.backend.textures.get('global_o0_read').value, 'hydra frame')

  compiled = compiledPlan([{
    op: '_read',
    args: { tex: { kind: 'output', name: 'o0' } },
    from: null,
    temp: 0,
    builtin: true
  }], 'o1')
  await renderer.compile('native read of Hydra surface')
  assert.equal(renderer.pipeline.backend.textures.get('global_o0_read').format, 'rgba8')
  assert.equal(renderer.pipeline.backend.textures.get('global_o0_read').value, 'hydra frame')

  compiled = native
  await renderer.compile('native source')
  assert.deepEqual(renderer.calls[3][1].shaderOverrides, {})
  assert.equal(renderer.pipeline.backend.textures.get('global_o0_read').format, 'rgba16f')

  renderer.pipeline.backend.textures.get('global_o0_read').value = 'native frame'
  compiled = compiledPlan([{
    op: 'hydra.prev',
    args: {},
    from: null,
    temp: 0
  }])
  await renderer.compile('prev after native source')
  assert.equal(renderer.pipeline.backend.textures.get('global_o0_read').format, 'rgba8')
  assert.equal(renderer.pipeline.backend.textures.get('global_o0_read').value, 'native frame')
})

test('createSurfaces retains promoted surface format during recompilation', async () => {
  const hydraSource = compiledPlan([{
    op: 'hydra.gradient',
    args: { speed: 0 },
    from: null,
    temp: 0
  }], 'o1')

  const readSource = compiledPlan([{
    op: 'hydra.src',
    args: { tex: { kind: 'output', name: 'o1' } },
    from: null,
    temp: 0
  }], 'o0')

  let compiled = hydraSource
  const textures = new Map()

  class CanvasRenderer {
    constructor() {
      this.pipeline = {
        graph: { textures: new Map(), passes: [] },
        backend: {
          textures,
          createTexture(name, spec) {
            textures.set(name, {
              format: spec.format,
              width: spec.width,
              height: spec.height,
              value: null
            })
          },
          copyTexture(source, target) {
            textures.get(target).value = textures.get(source).value
          },
          destroyTexture(name) { textures.delete(name) }
        },
        surfaces: new Map(),
        createSurfaces() {
          for (const name of ['o0', 'o1']) {
            const underscoreId = `global_${name}`
            const spec = this.graph?.textures?.get?.(underscoreId)
            const format = spec?.format || 'rgba16f'
            const readKey = `${underscoreId}_read`
            const writeKey = `${underscoreId}_write`
            const existing = textures.get(readKey)
            if (existing && existing.format === format) continue
            textures.set(readKey, { format, width: 1, height: 1, value: null })
            textures.set(writeKey, { format, width: 1, height: 1, value: null })
            this.surfaces.set(name, { read: readKey, write: writeKey })
          }
        }
      }
    }

    async compile(source, options) {
      this.pipeline.graph.textures = new Map()
      this.pipeline.createSurfaces()
      return this.pipeline
    }
  }

  const engine = {
    CanvasRenderer,
    compile() { return compiled }
  }
  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  await renderer.compile('hydra to o1')
  assert.equal(textures.get('global_o1_read').format, 'rgba8')
  textures.get('global_o1_read').value = 'pixel-data'

  compiled = readSource
  await renderer.compile('read o1 into o0')
  assert.equal(textures.get('global_o1_read').format, 'rgba8')
  assert.equal(textures.get('global_o1_read').value, 'pixel-data')
})

test('pre-compilation backup preserves surface data across format migration', async () => {
  const hydraPrevSource = compiledPlan([{
    op: 'hydra.prev',
    args: {},
    from: null,
    temp: 0
  }], 'o0')

  const nativeSource = compiledPlan([{
    op: 'synth.perlin',
    args: {},
    from: null,
    temp: 0
  }], 'o0')

  let compiled = nativeSource
  const textures = new Map()
  const copyOperations = []

  class CanvasRenderer {
    constructor() {
      this.pipeline = {
        graph: { textures: new Map(), passes: [] },
        backend: {
          textures,
          createTexture(name, spec) {
            textures.set(name, {
              format: spec.format,
              width: spec.width,
              height: spec.height,
              value: null
            })
          },
          copyTexture(source, target) {
            copyOperations.push([source, target])
            const src = textures.get(source)
            const dst = textures.get(target)
            if (src && dst) dst.value = src.value
          },
          destroyTexture(name) { textures.delete(name) }
        },
        surfaces: new Map(),
        createSurfaces() {
          const underscoreId = 'global_o0'
          const spec = this.graph?.textures?.get?.(underscoreId)
          const format = spec?.format || 'rgba16f'
          const readKey = `${underscoreId}_read`
          const writeKey = `${underscoreId}_write`
          const existing = textures.get(readKey)
          if (existing && existing.format === format) return
          textures.set(readKey, { format, width: 1, height: 1, value: null })
          textures.set(writeKey, { format, width: 1, height: 1, value: null })
          this.surfaces.set('o0', { read: readKey, write: writeKey })
        }
      }
    }

    async compile(source, options) {
      this.pipeline.graph.textures = new Map()
      this.pipeline.createSurfaces()
      return this.pipeline
    }
  }

  const engine = {
    CanvasRenderer,
    compile() { return compiled }
  }
  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  await renderer.compile('native start')
  assert.equal(textures.get('global_o0_read').format, 'rgba16f')
  textures.get('global_o0_read').value = 'pre-migration-data'

  // Compile hydra.prev which promotes o0 to rgba8 and preserves existing o0
  compiled = hydraPrevSource
  await renderer.compile('hydra prev')
  assert.equal(textures.get('global_o0_read').format, 'rgba8')
  assert.equal(textures.get('global_o0_read').value, 'pre-migration-data')
  assert.ok(copyOperations.length >= 2, 'Expected backup and restore copyTexture operations')
})

test('compileWithHydraParity propagates compiler errors and diagnostics with source locations unchanged', async () => {
  class CanvasRenderer {
    async compile() {
      return {}
    }
  }

  const err = new Error('Compilation failed with 1 error(s)')
  err.diagnostics = [
    {
      code: 'S001',
      message: 'read() is a starter node and cannot be chained inline.',
      location: { line: 3, column: 17 }
    }
  ]

  const engine = {
    CanvasRenderer,
    compile() {
      throw err
    }
  }

  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  await assert.rejects(
    async () => renderer.compile('search synth\n\n    diagProbe().read(o0).write(o1)'),
    (error) => {
      assert.equal(error.message, 'Compilation failed with 1 error(s)')
      assert.deepEqual(error.diagnostics, [
        {
          code: 'S001',
          message: 'read() is a starter node and cannot be chained inline.',
          location: { line: 3, column: 17 }
        }
      ])
      return true
    }
  )
})

test('compileWithHydraParity propagates structured lexer diagnostics attached to SyntaxError', async () => {
  class CanvasRenderer {
    async compile() {
      return {}
    }
  }

  const err = new SyntaxError("Unexpected character '@' at line 1 col 1")
  Object.defineProperty(err, 'diagnostic', {
    value: {
      code: 'L001',
      stage: 'lexer',
      severity: 'error',
      message: "Unexpected character '@' at line 1 col 1",
      location: { line: 1, column: 1 },
      span: { start: 0, end: 1 }
    },
    writable: true,
    configurable: true
  })

  const engine = {
    CanvasRenderer,
    compile() {
      throw err
    }
  }

  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  await assert.rejects(
    async () => renderer.compile('@noise()'),
    (error) => {
      assert.equal(error, err)
      assert.equal(error.message, "Unexpected character '@' at line 1 col 1")
      assert.deepEqual(error.diagnostic, {
        code: 'L001',
        stage: 'lexer',
        severity: 'error',
        message: "Unexpected character '@' at line 1 col 1",
        location: { line: 1, column: 1 },
        span: { start: 0, end: 1 }
      })
      return true
    }
  )
})

test('compileWithHydraParity propagates structured parser expectation diagnostics attached to SyntaxError', async () => {
  class CanvasRenderer {
    async compile() {
      return {}
    }
  }

  const errP001 = new SyntaxError("Expect '(' at line 2 col 8")
  Object.defineProperty(errP001, 'diagnostic', {
    value: {
      code: 'P001',
      stage: 'parser',
      severity: 'error',
      message: "Expect '(' at line 2 col 8",
      location: { line: 2, column: 8 },
      span: null
    },
    writable: true,
    configurable: true
  })

  let thrownErr = errP001
  const engine = {
    CanvasRenderer,
    compile() {
      throw thrownErr
    }
  }

  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  await assert.rejects(
    async () => renderer.compile('search synth\nrender o0'),
    (error) => {
      assert.equal(error, errP001)
      assert.equal(error.message, "Expect '(' at line 2 col 8")
      assert.deepEqual(error.diagnostic, {
        code: 'P001',
        stage: 'parser',
        severity: 'error',
        message: "Expect '(' at line 2 col 8",
        location: { line: 2, column: 8 },
        span: null
      })
      return true
    }
  )

  const errP002 = new SyntaxError("Expect ')' at line 2 col 10")
  Object.defineProperty(errP002, 'diagnostic', {
    value: {
      code: 'P002',
      stage: 'parser',
      severity: 'error',
      message: "Expect ')' at line 2 col 10",
      location: { line: 2, column: 10 },
      span: null
    },
    writable: true,
    configurable: true
  })

  thrownErr = errP002
  await assert.rejects(
    async () => renderer.compile('search synth\nrender(o0'),
    (error) => {
      assert.equal(error, errP002)
      assert.equal(error.message, "Expect ')' at line 2 col 10")
      assert.deepEqual(error.diagnostic, {
        code: 'P002',
        stage: 'parser',
        severity: 'error',
        message: "Expect ')' at line 2 col 10",
        location: { line: 2, column: 10 },
        span: null
      })
      return true
    }
  )

  const errUnlocated = new SyntaxError("Expect '(' at line undefined col undefined")
  Object.defineProperty(errUnlocated, 'diagnostic', {
    value: {
      code: 'P001',
      stage: 'parser',
      severity: 'error',
      message: "Expect '(' at line undefined col undefined",
      location: null,
      span: null
    },
    writable: true,
    configurable: true
  })

  thrownErr = errUnlocated
  await assert.rejects(
    async () => renderer.compile('search synth\nrender o0'),
    (error) => {
      assert.equal(error, errUnlocated)
      assert.equal(error.message, "Expect '(' at line undefined col undefined")
      assert.deepEqual(error.diagnostic, {
        code: 'P001',
        stage: 'parser',
        severity: 'error',
        message: "Expect '(' at line undefined col undefined",
        location: null,
        span: null
      })
      return true
    }
  )
})

test('compileWithHydraParity propagates structured parser automation diagnostics attached to SyntaxError', async () => {
  class CanvasRenderer {
    async compile() {
      return {}
    }
  }

  const errP003 = new SyntaxError("midi() requires 'channel' or 'zone' argument at line 2 col 24")
  Object.defineProperty(errP003, 'diagnostic', {
    value: {
      code: 'P003',
      stage: 'parser',
      severity: 'error',
      message: "midi() requires 'channel' or 'zone' argument at line 2 col 24",
      location: { line: 2, column: 24 },
      span: null
    },
    writable: true,
    configurable: true
  })

  let thrownErr = errP003
  const engine = {
    CanvasRenderer,
    compile() {
      throw thrownErr
    }
  }

  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  await assert.rejects(
    async () => renderer.compile('search synth\nlet x = midi()'),
    (error) => {
      assert.equal(error, errP003)
      assert.equal(error.message, "midi() requires 'channel' or 'zone' argument at line 2 col 24")
      assert.deepEqual(error.diagnostic, {
        code: 'P003',
        stage: 'parser',
        severity: 'error',
        message: "midi() requires 'channel' or 'zone' argument at line 2 col 24",
        location: { line: 2, column: 24 },
        span: null
      })
      return true
    }
  )

  const errUnlocatedP003 = new SyntaxError("midi() requires 'channel' or 'zone' argument at line undefined col undefined")
  Object.defineProperty(errUnlocatedP003, 'diagnostic', {
    value: {
      code: 'P003',
      stage: 'parser',
      severity: 'error',
      message: "midi() requires 'channel' or 'zone' argument at line undefined col undefined",
      location: null,
      span: null
    },
    writable: true,
    configurable: true
  })

  thrownErr = errUnlocatedP003
  await assert.rejects(
    async () => renderer.compile('search synth\nlet x = midi()'),
    (error) => {
      assert.equal(error, errUnlocatedP003)
      assert.equal(error.message, "midi() requires 'channel' or 'zone' argument at line undefined col undefined")
      assert.deepEqual(error.diagnostic, {
        code: 'P003',
        stage: 'parser',
        severity: 'error',
        message: "midi() requires 'channel' or 'zone' argument at line undefined col undefined",
        location: null,
        span: null
      })
      return true
    }
  )
})

test('compileWithHydraParity propagates structured parser search directive diagnostics attached to SyntaxError', async () => {
  class CanvasRenderer {
    async compile() {
      return {}
    }
  }

  const errP004 = new SyntaxError("Expected namespace identifier after search at line 1 col 7")
  Object.defineProperty(errP004, 'diagnostic', {
    value: {
      code: 'P004',
      stage: 'parser',
      severity: 'error',
      message: "Expected namespace identifier after search at line 1 col 7",
      location: { line: 1, column: 7 },
      span: null
    },
    writable: true,
    configurable: true
  })

  let thrownErr = errP004
  const engine = {
    CanvasRenderer,
    compile() {
      throw thrownErr
    }
  }

  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  await assert.rejects(
    async () => renderer.compile('search'),
    (error) => {
      assert.equal(error, errP004)
      assert.equal(error.message, "Expected namespace identifier after search at line 1 col 7")
      assert.deepEqual(error.diagnostic, {
        code: 'P004',
        stage: 'parser',
        severity: 'error',
        message: "Expected namespace identifier after search at line 1 col 7",
        location: { line: 1, column: 7 },
        span: null
      })
      return true
    }
  )

  const errUnlocatedP004 = new SyntaxError("Missing required 'search' directive. Every program must start with 'search <namespace>, ...' to specify namespace search order.")
  Object.defineProperty(errUnlocatedP004, 'diagnostic', {
    value: {
      code: 'P004',
      stage: 'parser',
      severity: 'error',
      message: "Missing required 'search' directive. Every program must start with 'search <namespace>, ...' to specify namespace search order.",
      location: null,
      span: null
    },
    writable: true,
    configurable: true
  })

  thrownErr = errUnlocatedP004
  await assert.rejects(
    async () => renderer.compile(''),
    (error) => {
      assert.equal(error, errUnlocatedP004)
      assert.equal(error.message, "Missing required 'search' directive. Every program must start with 'search <namespace>, ...' to specify namespace search order.")
      assert.deepEqual(error.diagnostic, {
        code: 'P004',
        stage: 'parser',
        severity: 'error',
        message: "Missing required 'search' directive. Every program must start with 'search <namespace>, ...' to specify namespace search order.",
        location: null,
        span: null
      })
      return true
    }
  )
})

test('compileWithHydraParity preserves pipeline sink deferral contract across recompilation', async () => {
  let deferState = false
  const textures = new Map()

  class MockPipeline {
    constructor() {
      this.graph = { textures: new Map(), passes: [] }
      this.backend = {
        textures,
        createTexture(name, spec) { textures.set(name, spec) },
        destroyTexture(name) { textures.delete(name) }
      }
      this.surfaces = new Map()
      this.sinkManager = {
        shouldDeferRender() { return deferState }
      }
    }
    createSurfaces() {}
    shouldDeferRender() {
      return this.sinkManager.shouldDeferRender()
    }
  }

  class CanvasRenderer {
    constructor() {
      this.pipeline = new MockPipeline()
      this._deferredFrameCount = 0
    }
    async compile() {
      return this.pipeline
    }
    get deferredFrameCount() {
      return this._deferredFrameCount
    }
  }

  const engine = {
    CanvasRenderer,
    compile() {
      return compiledPlan([{
        op: 'hydra.gradient',
        args: { speed: 0 },
        from: null,
        temp: 0
      }], 'o0')
    }
  }

  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()
  const pipeline = await renderer.compile('search hydra\ngradient(speed: 0).write(o0)')

  assert.equal(pipeline, renderer.pipeline)
  assert.equal(typeof pipeline.shouldDeferRender, 'function')
  assert.equal(pipeline.shouldDeferRender(), false)
  assert.equal(renderer.deferredFrameCount, 0)

  deferState = true
  assert.equal(pipeline.shouldDeferRender(), true)

  const recompiledPipeline = await renderer.compile('search hydra\nosc(frequency: 60).write(o0)')
  assert.equal(recompiledPipeline, renderer.pipeline)
  assert.equal(recompiledPipeline.shouldDeferRender(), true)

  deferState = false
  assert.equal(recompiledPipeline.shouldDeferRender(), false)
})

test('compileWithHydraParity propagates structured parser output validation diagnostics attached to SyntaxError', async () => {
  class CanvasRenderer {
    async compile() {
      return {}
    }
  }

  const errP005 = new SyntaxError("write() requires an explicit surface reference (e.g., o0, o1, xyz0, vel0, rgba0, mesh0, none) at line 2 col 21")
  Object.defineProperty(errP005, 'diagnostic', {
    value: {
      code: 'P005',
      stage: 'parser',
      severity: 'error',
      message: "write() requires an explicit surface reference (e.g., o0, o1, xyz0, vel0, rgba0, mesh0, none) at line 2 col 21",
      location: { line: 2, column: 21 },
      span: null
    },
    writable: true,
    configurable: true
  })

  let thrownErr = errP005
  const engine = {
    CanvasRenderer,
    compile() {
      throw thrownErr
    }
  }

  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  await assert.rejects(
    async () => renderer.compile('search synth\nnoise().write()'),
    (error) => {
      assert.equal(error, errP005)
      assert.equal(error.message, "write() requires an explicit surface reference (e.g., o0, o1, xyz0, vel0, rgba0, mesh0, none) at line 2 col 21")
      assert.deepEqual(error.diagnostic, {
        code: 'P005',
        stage: 'parser',
        severity: 'error',
        message: "write() requires an explicit surface reference (e.g., o0, o1, xyz0, vel0, rgba0, mesh0, none) at line 2 col 21",
        location: { line: 2, column: 21 },
        span: null
      })
      return true
    }
  )

  const errUnlocatedP005 = new SyntaxError("Expected output reference in render()")
  Object.defineProperty(errUnlocatedP005, 'diagnostic', {
    value: {
      code: 'P005',
      stage: 'parser',
      severity: 'error',
      message: "Expected output reference in render()",
      location: null,
      span: null
    },
    writable: true,
    configurable: true
  })

  thrownErr = errUnlocatedP005
  await assert.rejects(
    async () => renderer.compile('search synth\nrender(none)'),
    (error) => {
      assert.equal(error, errUnlocatedP005)
      assert.equal(error.message, "Expected output reference in render()")
      assert.deepEqual(error.diagnostic, {
        code: 'P005',
        stage: 'parser',
        severity: 'error',
        message: "Expected output reference in render()",
        location: null,
        span: null
      })
      return true
    }
  )
})

test('compileWithHydraParity propagates structured parser subchain validation diagnostics attached to SyntaxError', async () => {
  class CanvasRenderer {
    async compile() {
      return {}
    }
  }

  const errP006 = new SyntaxError("Expected '.' before chain element in subchain body at line 2 col 28")
  Object.defineProperty(errP006, 'diagnostic', {
    value: {
      code: 'P006',
      stage: 'parser',
      severity: 'error',
      message: "Expected '.' before chain element in subchain body at line 2 col 28",
      location: { line: 2, column: 28 },
      span: null
    },
    writable: true,
    configurable: true
  })

  let thrownErr = errP006
  const engine = {
    CanvasRenderer,
    compile() {
      throw thrownErr
    }
  }

  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  await assert.rejects(
    async () => renderer.compile('search synth\nnoise().subchain() { invert() }'),
    (error) => {
      assert.equal(error, errP006)
      assert.equal(error.message, "Expected '.' before chain element in subchain body at line 2 col 28")
      assert.deepEqual(error.diagnostic, {
        code: 'P006',
        stage: 'parser',
        severity: 'error',
        message: "Expected '.' before chain element in subchain body at line 2 col 28",
        location: { line: 2, column: 28 },
        span: null
      })
      return true
    }
  )

  const errUnlocatedP006 = new SyntaxError("Subchain body cannot be empty at line undefined col undefined")
  Object.defineProperty(errUnlocatedP006, 'diagnostic', {
    value: {
      code: 'P006',
      stage: 'parser',
      severity: 'error',
      message: "Subchain body cannot be empty at line undefined col undefined",
      location: null,
      span: null
    },
    writable: true,
    configurable: true
  })

  thrownErr = errUnlocatedP006
  await assert.rejects(
    async () => renderer.compile('search synth\nnoise().subchain() {}'),
    (error) => {
      assert.equal(error, errUnlocatedP006)
      assert.equal(error.message, "Subchain body cannot be empty at line undefined col undefined")
      assert.deepEqual(error.diagnostic, {
        code: 'P006',
        stage: 'parser',
        severity: 'error',
        message: "Subchain body cannot be empty at line undefined col undefined",
        location: null,
        span: null
      })
      return true
    }
  )
})

test('compileWithHydraParity propagates structured parser call-form validation diagnostics attached to SyntaxError (P007)', async () => {
  class CanvasRenderer {
    async compile() {
      return {}
    }
  }

  const errP007 = new SyntaxError("Cannot mix positional and keyword arguments at line 2 col 14")
  Object.defineProperty(errP007, 'diagnostic', {
    value: {
      code: 'P007',
      stage: 'parser',
      severity: 'error',
      message: "Cannot mix positional and keyword arguments at line 2 col 14",
      location: { line: 2, column: 14 },
      span: null
    },
    writable: true,
    configurable: true
  })

  let thrownErr = errP007
  const engine = {
    CanvasRenderer,
    compile() {
      throw thrownErr
    }
  }

  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  await assert.rejects(
    async () => renderer.compile('search synth\ndiagProbe(1, x: 2)'),
    (error) => {
      assert.equal(error, errP007)
      assert.equal(error.message, "Cannot mix positional and keyword arguments at line 2 col 14")
      assert.deepEqual(error.diagnostic, {
        code: 'P007',
        stage: 'parser',
        severity: 'error',
        message: "Cannot mix positional and keyword arguments at line 2 col 14",
        location: { line: 2, column: 14 },
        span: null
      })
      return true
    }
  )

  const errFromP007 = new SyntaxError("'from' requires exactly two arguments (namespace, call) at line 2 col 9")
  Object.defineProperty(errFromP007, 'diagnostic', {
    value: {
      code: 'P007',
      stage: 'parser',
      severity: 'error',
      message: "'from' requires exactly two arguments (namespace, call) at line 2 col 9",
      location: { line: 2, column: 9 },
      span: null
    },
    writable: true,
    configurable: true
  })

  thrownErr = errFromP007
  await assert.rejects(
    async () => renderer.compile('search synth\nfrom(synth)'),
    (error) => {
      assert.equal(error, errFromP007)
      assert.equal(error.message, "'from' requires exactly two arguments (namespace, call) at line 2 col 9")
      assert.deepEqual(error.diagnostic, {
        code: 'P007',
        stage: 'parser',
        severity: 'error',
        message: "'from' requires exactly two arguments (namespace, call) at line 2 col 9",
        location: { line: 2, column: 9 },
        span: null
      })
      return true
    }
  )

  const errUnlocatedP007 = new SyntaxError("Cannot mix positional and keyword arguments")
  Object.defineProperty(errUnlocatedP007, 'diagnostic', {
    value: {
      code: 'P007',
      stage: 'parser',
      severity: 'error',
      message: "Cannot mix positional and keyword arguments",
      location: null,
      span: null
    },
    writable: true,
    configurable: true
  })

  thrownErr = errUnlocatedP007
  await assert.rejects(
    async () => renderer.compile('search synth\ndiagProbe(1, x: 2)'),
    (error) => {
      assert.equal(error, errUnlocatedP007)
      assert.equal(error.message, "Cannot mix positional and keyword arguments")
      assert.deepEqual(error.diagnostic, {
        code: 'P007',
        stage: 'parser',
        severity: 'error',
        message: "Cannot mix positional and keyword arguments",
        location: null,
        span: null
      })
      return true
    }
  )
})

test('compileWithHydraParity propagates structured parser expectation diagnostics with explicit null location and span attached to SyntaxError (P001)', async () => {
  class CanvasRenderer {
    async compile() {
      return {}
    }
  }

  const errNumberP001 = new SyntaxError("Expected number")
  Object.defineProperty(errNumberP001, 'diagnostic', {
    value: {
      code: 'P001',
      stage: 'parser',
      severity: 'error',
      message: "Expected number",
      location: null,
      span: null
    },
    writable: true,
    configurable: true
  })

  const engine = {
    CanvasRenderer,
    compile() {
      throw errNumberP001
    }
  }

  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  await assert.rejects(
    async () => renderer.compile('search synth\nnoise([true])'),
    (error) => {
      assert.equal(error, errNumberP001)
      assert.equal(error.message, "Expected number")
      assert.deepEqual(error.diagnostic, {
        code: 'P001',
        stage: 'parser',
        severity: 'error',
        message: "Expected number",
        location: null,
        span: null
      })
      return true
    }
  )
})

test('compileWithHydraParity forwards options to engine.compile', async () => {
  class CanvasRenderer {
    async compile() {
      return {}
    }
  }

  let capturedSource = null
  let capturedOptions = null
  const engine = {
    CanvasRenderer,
    compile(source, options) {
      capturedSource = source
      capturedOptions = options
      return {
        plans: [],
        diagnostics: []
      }
    }
  }

  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()
  await renderer.compile('search hydra\nosc().write(o0)', { subchainArguments: 'strict' })

  assert.equal(capturedSource, 'search hydra\nosc().write(o0)')
  assert.deepEqual(capturedOptions, { subchainArguments: 'strict' })
})

test('compileWithHydraParity propagates numeric-coercion diagnostics with source position span attached to SyntaxError (P001)', async () => {
  class CanvasRenderer {
    async compile() {
      return {}
    }
  }

  const errNumberCoercionP001 = new SyntaxError("Expected number")
  Object.defineProperty(errNumberCoercionP001, 'diagnostic', {
    value: {
      code: 'P001',
      stage: 'parser',
      severity: 'error',
      message: "Expected number",
      location: { line: 2, column: 9 },
      span: { start: 21, end: 22 }
    },
    writable: true,
    configurable: true
  })

  const engine = {
    CanvasRenderer,
    compile() {
      throw errNumberCoercionP001
    }
  }

  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  await assert.rejects(
    async () => renderer.compile('search synth\nlet x = [1] + 1'),
    (error) => {
      assert.equal(error, errNumberCoercionP001)
      assert.equal(error.message, "Expected number")
      assert.deepEqual(error.diagnostic, {
        code: 'P001',
        stage: 'parser',
        severity: 'error',
        message: "Expected number",
        location: { line: 2, column: 9 },
        span: { start: 21, end: 22 }
      })
      return true
    }
  )
})

test('compileWithHydraParity propagates structured parser subchain argument validation diagnostics attached to SyntaxError (P008, P009, P010)', async () => {
  class CanvasRenderer {
    async compile() {
      return {}
    }
  }

  const errP008 = new SyntaxError("Unknown subchain argument 'bad' at line 2 col 18. Valid keys: name, id. The value is discarded.")
  Object.defineProperty(errP008, 'diagnostic', {
    value: {
      code: 'P008',
      stage: 'parser',
      severity: 'error',
      message: "Unknown subchain argument 'bad' at line 2 col 18. Valid keys: name, id. The value is discarded.",
      location: { line: 2, column: 18 },
      span: { start: 30, end: 33 }
    },
    writable: true,
    configurable: true
  })

  let thrownErr = errP008
  const engine = {
    CanvasRenderer,
    compile() {
      throw thrownErr
    }
  }

  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  await assert.rejects(
    async () => renderer.compile('search synth\nnoise().subchain(bad: "x") { .noise() }.write(o0)', { subchainArguments: 'strict' }),
    (error) => {
      assert.equal(error, errP008)
      assert.equal(error.message, "Unknown subchain argument 'bad' at line 2 col 18. Valid keys: name, id. The value is discarded.")
      assert.deepEqual(error.diagnostic, {
        code: 'P008',
        stage: 'parser',
        severity: 'error',
        message: "Unknown subchain argument 'bad' at line 2 col 18. Valid keys: name, id. The value is discarded.",
        location: { line: 2, column: 18 },
        span: { start: 30, end: 33 }
      })
      return true
    }
  )

  const errP009 = new SyntaxError("Duplicate subchain argument 'name' at line 2 col 28. Later values override earlier ones.")
  Object.defineProperty(errP009, 'diagnostic', {
    value: {
      code: 'P009',
      stage: 'parser',
      severity: 'error',
      message: "Duplicate subchain argument 'name' at line 2 col 28. Later values override earlier ones.",
      location: { line: 2, column: 28 },
      span: { start: 40, end: 44 }
    },
    writable: true,
    configurable: true
  })

  thrownErr = errP009
  await assert.rejects(
    async () => renderer.compile('search synth\nnoise().subchain(name: "a", name: "b") { .noise() }.write(o0)', { subchainArguments: 'strict' }),
    (error) => {
      assert.equal(error, errP009)
      assert.equal(error.message, "Duplicate subchain argument 'name' at line 2 col 28. Later values override earlier ones.")
      assert.deepEqual(error.diagnostic, {
        code: 'P009',
        stage: 'parser',
        severity: 'error',
        message: "Duplicate subchain argument 'name' at line 2 col 28. Later values override earlier ones.",
        location: { line: 2, column: 28 },
        span: { start: 40, end: 44 }
      })
      return true
    }
  )

  const errP010 = new SyntaxError("Missing ',' between subchain arguments at line 2 col 28")
  Object.defineProperty(errP010, 'diagnostic', {
    value: {
      code: 'P010',
      stage: 'parser',
      severity: 'error',
      message: "Missing ',' between subchain arguments at line 2 col 28",
      location: { line: 2, column: 28 },
      span: { start: 40, end: 44 }
    },
    writable: true,
    configurable: true
  })

  thrownErr = errP010
  await assert.rejects(
    async () => renderer.compile('search synth\nnoise().subchain(name: "a" id: "b") { .noise() }.write(o0)', { subchainArguments: 'strict' }),
    (error) => {
      assert.equal(error, errP010)
      assert.equal(error.message, "Missing ',' between subchain arguments at line 2 col 28")
      assert.deepEqual(error.diagnostic, {
        code: 'P010',
        stage: 'parser',
        severity: 'error',
        message: "Missing ',' between subchain arguments at line 2 col 28",
        location: { line: 2, column: 28 },
        span: { start: 40, end: 44 }
      })
      return true
    }
  )
})

test('compileWithHydraParity propagates effect definition validation errors attached to Error', async () => {
  class CanvasRenderer {
    async compile() {
      return {}
    }
  }

  const errValidationGAP003 = new Error("Invalid effect definition")
  errValidationGAP003.errors = [
    "Effect 'bad': globals.size: 'min' must be a number",
    "Effect 'bad': passes[0]: 'program' must be a non-empty string"
  ]

  const engine = {
    CanvasRenderer,
    compile() {
      throw errValidationGAP003
    }
  }

  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  await assert.rejects(
    async () => renderer.compile('search hydra\nbadEffect()'),
    (error) => {
      assert.equal(error, errValidationGAP003)
      assert.equal(error.message, "Invalid effect definition")
      assert.deepEqual(error.errors, [
        "Effect 'bad': globals.size: 'min' must be a number",
        "Effect 'bad': passes[0]: 'program' must be a non-empty string"
      ])
      return true
    }
  )
})

test('compileWithHydraParity propagates texture policy validation errors attached to Error', async () => {
  class CanvasRenderer {
    async compile() {
      return {}
    }
  }

  const errTexturePolicyGAP004 = new Error("Invalid texture specification")
  errTexturePolicyGAP004.errors = [
    "Texture 'noiseTex': \"filter\" is only supported on 3D texture specs (\"textures3d\")",
    "Texture 'mipTex': \"mipmaps\" must be a boolean",
    "Texture 'persistTex': \"persistent\" must be a boolean"
  ]

  const engine = {
    CanvasRenderer,
    compile() {
      throw errTexturePolicyGAP004
    }
  }

  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  await assert.rejects(
    async () => renderer.compile('search hydra\nnoise().write(o0)'),
    (error) => {
      assert.equal(error, errTexturePolicyGAP004)
      assert.equal(error.message, "Invalid texture specification")
      assert.deepEqual(error.errors, [
        "Texture 'noiseTex': \"filter\" is only supported on 3D texture specs (\"textures3d\")",
        "Texture 'mipTex': \"mipmaps\" must be a boolean",
        "Texture 'persistTex': \"persistent\" must be a boolean"
      ])
      return true
    }
  )
})

test('compileWithHydraParity propagates pass property validation errors attached to Error', async () => {
  class CanvasRenderer {
    async compile() {
      return {}
    }
  }

  const errPassPolicyGAP005 = new Error("Invalid pass specification")
  errPassPolicyGAP005.errors = [
    "Pass 0 property 'viewport' must be an object with numeric x, y, width, height",
    "Pass 0 property 'samplerTypes' must be an object mapping sampler names to sampler type strings",
    "Pass 0 property 'clear' must be a boolean"
  ]

  const engine = {
    CanvasRenderer,
    compile() {
      throw errPassPolicyGAP005
    }
  }

  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  await assert.rejects(
    async () => renderer.compile('search hydra\nnoise().write(o0)'),
    (error) => {
      assert.equal(error, errPassPolicyGAP005)
      assert.equal(error.message, "Invalid pass specification")
      assert.deepEqual(error.errors, [
        "Pass 0 property 'viewport' must be an object with numeric x, y, width, height",
        "Pass 0 property 'samplerTypes' must be an object mapping sampler names to sampler type strings",
        "Pass 0 property 'clear' must be a boolean"
      ])
      return true
    }
  )
})

test('compileWithHydraParity preserves texture policy and pass property contracts across recompilation', async () => {
  const textures = new Map()

  class MockPipeline {
    constructor() {
      this.graph = {
        textures: new Map([
          ['global_o0', { width: 'screen', height: 'screen', format: 'rgba32f', mipmaps: true, persistent: true }]
        ]),
        passes: [
          {
            name: 'render_hydra',
            program: 'gradient',
            type: 'render',
            clear: true,
            viewport: { x: 0, y: 0, width: 640, height: 360 },
            samplerTypes: { noiseTex: 'sampler3D' },
            nodeId: 'node_0'
          }
        ]
      }
      this.backend = {
        textures,
        createTexture(name, spec) { textures.set(name, spec) },
        destroyTexture(name) { textures.delete(name) }
      }
      this.surfaces = new Map()
    }
    createSurfaces() {
      for (const [name, spec] of this.graph.textures) {
        this.backend.createTexture(`${name}_read`, spec)
        this.backend.createTexture(`${name}_write`, spec)
      }
    }
    shouldDeferRender() { return false }
  }

  class CanvasRenderer {
    constructor() {
      this.pipeline = new MockPipeline()
      this._deferredFrameCount = 0
    }
    async compile() {
      this.pipeline.createSurfaces()
      return this.pipeline
    }
    get deferredFrameCount() { return this._deferredFrameCount }
  }

  const engine = {
    CanvasRenderer,
    compile() {
      return compiledPlan([{
        op: 'hydra.gradient',
        args: { speed: 1 },
        from: null,
        temp: 0
      }], 'o0')
    }
  }

  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()
  const compiled = await renderer.compile('search hydra\ngradient(1).write(o0)')

  const spec = compiled.graph.textures.get('global_o0')
  assert.equal(spec.mipmaps, true)
  assert.equal(spec.persistent, true)

  const pass = compiled.graph.passes[0]
  assert.equal(pass.name, 'render_hydra')
  assert.equal(pass.type, 'render')
  assert.equal(pass.clear, true)
  assert.deepEqual(pass.viewport, { x: 0, y: 0, width: 640, height: 360 })
  assert.deepEqual(pass.samplerTypes, { noiseTex: 'sampler3D' })
})

test('compileWithHydraParity preserves texture policies across WebGPU format retention', async () => {
  const textures = new Map([
    ['global_o0_read', { format: 'rgba16float' }],
    ['global_o0_write', { format: 'rgba16float' }]
  ])

  class WebGPUMockPipeline {
    constructor() {
      this.graph = {
        textures: new Map([
          ['global_o0', { width: 'screen', height: 'screen', format: 'rgba32f', mipmaps: false, persistent: true }]
        ]),
        passes: []
      }
      this.backend = {
        getName() { return 'WebGPU' },
        textures,
        createTexture(name, spec) { textures.set(name, spec) },
        destroyTexture(name) { textures.delete(name) },
        copyTexture() {}
      }
      this.surfaces = new Map([
        ['o0', { read: 'global_o0_read', write: 'global_o0_write' }]
      ])
    }
    createSurfaces() {}
    shouldDeferRender() { return false }
  }

  class CanvasRenderer {
    constructor() {
      this.pipeline = new WebGPUMockPipeline()
    }
    async compile() {
      return this.pipeline
    }
  }

  const engine = {
    CanvasRenderer,
    compile() {
      return compiledPlan([
        {
          op: 'hydra.src',
          args: { tex: { kind: 'output', name: 'o0' } },
          from: null,
          temp: 0
        },
        {
          op: 'hydra.gradient',
          args: { speed: 1 },
          from: 0,
          temp: 1
        }
      ], 'o0')
    }
  }

  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()
  const compiled = await renderer.compile('search hydra\nsrc(o0).gradient(1).write(o0)')

  const spec = compiled.graph.textures.get('global_o0')
  assert.equal(spec.format, 'rgba16float', 'WebGPU actual surface format should be retained')
  assert.equal(spec.mipmaps, false, 'explicit mipmaps: false should be preserved')
  assert.equal(spec.persistent, true, 'explicit persistent: true should be preserved')
})

test('formats boolean and numeric edge cases into valid GLSL in fused shaders', () => {
  const check = (speed) => {
    const compiled = compiledPlan([{
      op: 'hydra.gradient',
      args: { speed },
      from: null,
      temp: 0
    }])
    return buildHydraShaderOverrides(compiled).shaderOverrides[0].gradient.glsl
  }

  assert.match(check(false), /return _hydra_gradient\(_st, 0\.0\);/)
  assert.match(check(true), /return _hydra_gradient\(_st, 1\.0\);/)
  assert.match(check(1e21), /return _hydra_gradient\(_st, 1e\+21\);/)
  assert.doesNotMatch(check(1e21), /1e\+21\.0/)
  assert.match(check(-0), /return _hydra_gradient\(_st, -0\.0\);/)
})

test('reconcileSurfaceFormats cleans up preBackups when pipeline resources are unavailable', async () => {
  const hydraPrevSource = compiledPlan([{
    op: 'hydra.prev',
    args: {},
    from: null,
    temp: 0
  }], 'o0')

  const nativeSource = compiledPlan([{
    op: 'synth.perlin',
    args: {},
    from: null,
    temp: 0
  }], 'o0')

  let compiled = nativeSource
  const textures = new Map()
  const destroyed = []

  class CanvasRenderer {
    constructor() {
      this.pipeline = {
        graph: { textures: new Map(), passes: [] },
        backend: {
          textures,
          createTexture(name, spec) {
            textures.set(name, {
              format: spec.format,
              width: spec.width,
              height: spec.height,
              value: null
            })
          },
          copyTexture() {},
          destroyTexture(name) {
            textures.delete(name)
            destroyed.push(name)
          }
        },
        surfaces: new Map(),
        createSurfaces() {
          const underscoreId = 'global_o0'
          const format = 'rgba16f'
          const readKey = `${underscoreId}_read`
          const writeKey = `${underscoreId}_write`
          textures.set(readKey, { format, width: 1, height: 1, value: null })
          textures.set(writeKey, { format, width: 1, height: 1, value: null })
          this.surfaces.set('o0', { read: readKey, write: writeKey })
        }
      }
    }

    async compile(source, options) {
      // Simulate pipeline returning without graph.textures
      this.pipeline.graph = null
      return this.pipeline
    }
  }

  const engine = {
    CanvasRenderer,
    compile() { return compiled }
  }
  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  renderer.pipeline.createSurfaces()
  assert.equal(textures.get('global_o0_read').format, 'rgba16f')

  compiled = hydraPrevSource
  await renderer.compile('hydra prev')
  assert.ok(destroyed.some(name => name.startsWith('_hydra_surface_backup_o0_')), 'Pre-compilation backup should be destroyed')
})

test('formats scalar and boolean literals into vector constructors in fused shaders', () => {
  const testEffect = {
    name: 'testVec',
    type: 'color',
    inputs: [
      { type: 'vec4', name: 'color', default: 1 },
      { type: 'vec2', name: 'offset', default: 0 }
    ],
    glsl: 'return _c0 * color + vec4(offset, 0.0, 0.0);'
  }
  EFFECTS.set('testVec', testEffect)
  try {
    const compiled = compiledPlan([
      {
        op: 'hydra.gradient',
        args: {},
        from: null,
        temp: 0
      },
      {
        op: 'hydra.testVec',
        args: { color: 0.5, offset: true },
        from: 0,
        temp: 1
      }
    ])
    const shader = buildHydraShaderOverrides(compiled).shaderOverrides[1].testVec.glsl
    assert.match(shader, /_hydra_testVec\(_hydra_node_0\(_st\), vec4\(0\.5\), vec2\(1\.0\)\)/)
  } finally {
    EFFECTS.delete('testVec')
  }
})

test('rejects a vector input whose array length does not match its components', () => {
  const override = scale => buildHydraShaderOverrides(compiledPlan([
    { op: 'hydra.gradient', args: { speed: 0 }, from: null, temp: 0 },
    { op: 'hydra.sum', args: { scale }, from: 0, temp: 1 }
  ]))
  // A vec4 input that is inlined as a constructor must carry exactly four
  // scalars. A three-component array compiles to `vec4(a, b, c)`, which the
  // shader compiler rejects at render time with a message that names neither
  // the effect nor the input.
  assert.throws(() => override([1, 2, 3]),
    /Hydra input 'scale' of effect 'sum' expects 4 components; got 3/)
  assert.throws(() => override([1, 2, 3, 4, 5]),
    /Hydra input 'scale' of effect 'sum' expects 4 components; got 5/)
  // A component that is not a finite number must be reported, not inlined as
  // an unrelated identifier (the fused program then falls back to a per-effect
  // uniform the engine cannot pack and the sketch renders wrong pixels).
  assert.throws(() => override([[1, 2], [3, 4], [5, 6], [7, 8]]),
    /Hydra input 'scale' of effect 'sum' expects a finite number at component 0; got \[1,2\]/)
  assert.throws(() => override([0.5, Infinity, 0.5, 0.5]),
    /Hydra input 'scale' of effect 'sum' expects a finite number at component 1; got null/)
  // A non-finite scalar cannot become a shader literal either.
  assert.throws(() => buildHydraShaderOverrides(compiledPlan([
    { op: 'hydra.gradient', args: { speed: Number.POSITIVE_INFINITY }, from: null, temp: 0 }
  ])), /Hydra input 'speed' of effect 'gradient' expects a finite number; got Infinity/)
  // A single scalar splats across the components.
  assert.match(override(0.5).shaderOverrides[1].sum.glsl,
    /return _hydra_sum\(_hydra_node_0\(_st\), vec4\(0\.5\)\);/)
  assert.match(override([{ value: 0.25 }, 0.25, { value: 0.25 }, 0.25]).shaderOverrides[1].sum.glsl,
    /return _hydra_sum\(_hydra_node_0\(_st\), vec4\(0\.25, 0\.25, 0\.25, 0\.25\)\);/)
  assert.throws(() => override([{ value: Number.POSITIVE_INFINITY }, 0.25, 0.25, 0.25]),
    /Hydra input 'scale' of effect 'sum' expects a finite number at component 0/)
  // A four-component array fills the constructor component by component.
  assert.match(override([0.25, 0.25, 0.25, 0.25]).shaderOverrides[1].sum.glsl,
    /return _hydra_sum\(_hydra_node_0\(_st\), vec4\(0\.25, 0\.25, 0\.25, 0\.25\)\);/)
})

test('compileWithHydraParity rejects a compile whose fused program would carry a malformed input', async () => {
  class CanvasRenderer {
    async compile() {
      return {}
    }
  }

  const plan = compiledPlan([
    { op: 'hydra.gradient', args: { speed: 0 }, from: null, temp: 0 },
    { op: 'hydra.sum', args: { scale: [1, 2, 3] }, from: 0, temp: 1 }
  ])

  const engine = {
    CanvasRenderer,
    compile() {
      return plan
    }
  }

  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  // A malformed value reaches the caller as a compile error naming the
  // effect and the argument. If the plan-level error were swallowed, the
  // compile would succeed and render the per-effect program with a uniform
  // the engine cannot pack.
  await assert.rejects(
    async () => renderer.compile('search hydra\ngradient(speed: 0).sum(scale: [1, 2, 3]).write(o0)'),
    (error) => {
      assert.match(error.message, /Hydra input 'scale' of effect 'sum' expects 4 components; got 3/)
      return true
    }
  )
})

test('compileWithHydraParity cleans up all created backup textures if copyTexture throws on a second preserved surface', async () => {
  const textures = new Map()
  const destroyed = []
  let copyCount = 0

  const hydraMultiPreserve = {
    plans: [
      ...compiledPlan([{ op: 'hydra.src', args: { tex: { kind: 'output', name: 'o0' } }, from: null, temp: 0 }], 'o0').plans,
      ...compiledPlan([{ op: 'hydra.src', args: { tex: { kind: 'output', name: 'o1' } }, from: null, temp: 1 }], 'o1').plans
    ]
  }

  class CanvasRenderer {
    constructor() {
      this.pipeline = {
        graph: { textures: new Map() },
        backend: {
          textures,
          createTexture(name, spec) {
            textures.set(name, { ...spec })
          },
          copyTexture(_src, _dst) {
            copyCount += 1
            if (copyCount === 2) throw new Error('copyTexture failed on second surface')
          },
          destroyTexture(name) {
            textures.delete(name)
            destroyed.push(name)
          }
        },
        surfaces: new Map(),
        createSurfaces() {
          for (const s of ['o0', 'o1']) {
            textures.set(`global_${s}_read`, { format: 'rgba16f', width: 4, height: 4 })
            textures.set(`global_${s}_write`, { format: 'rgba16f', width: 4, height: 4 })
            this.surfaces.set(s, { read: `global_${s}_read`, write: `global_${s}_write` })
          }
        }
      }
    }
    async compile() { return this.pipeline }
  }

  const engine = { CanvasRenderer, compile: () => hydraMultiPreserve }
  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()
  renderer.pipeline.createSurfaces()

  await assert.rejects(() => renderer.compile('hydra two-surface'), /copyTexture failed on second surface/)
  const remainingBackups = [...textures.keys()].filter(k => k.startsWith('_hydra_surface_backup_'))
  assert.deepEqual(remainingBackups, [], `all backup textures must be destroyed on failure; leaked: ${JSON.stringify(remainingBackups)}`)
  assert.equal(destroyed.filter(k => k.startsWith('_hydra_surface_backup_')).length, 2, 'both first and failed second backup textures must be destroyed')
})

test('reconcileSurfaceFormats creates all backups before destroying existing surfaces and cleans up on backup failure', async () => {
  const textures = new Map()
  const destroyed = []
  let copyCount = 0

  const hydraTwoSurfaces = {
    plans: [
      ...compiledPlan([{ op: 'hydra.src', args: { tex: { kind: 'output', name: 'o0' } }, from: null, temp: 0 }], 'o0').plans,
      ...compiledPlan([{ op: 'hydra.src', args: { tex: { kind: 'output', name: 'o1' } }, from: null, temp: 1 }], 'o1').plans
    ]
  }

  class CanvasRenderer {
    constructor() {
      this.pipeline = null
    }
    async compile() {
      const pipeline = {
        graph: { textures: new Map() },
        backend: {
          textures,
          createTexture(name, spec) { textures.set(name, { ...spec }) },
          copyTexture(_src, _dst) {
            copyCount += 1
            if (copyCount === 2) throw new Error('reconcile copyTexture failed')
          },
          destroyTexture(name) {
            textures.delete(name)
            destroyed.push(name)
          }
        },
        surfaces: new Map(),
        createSurfaces() {
          for (const s of ['o0', 'o1']) {
            textures.set(`global_${s}_read`, { format: 'rgba16f', width: 4, height: 4 })
            textures.set(`global_${s}_write`, { format: 'rgba16f', width: 4, height: 4 })
            this.surfaces.set(s, { read: `global_${s}_read`, write: `global_${s}_write` })
          }
        }
      }
      pipeline.createSurfaces()
      this.pipeline = pipeline
      return pipeline
    }
  }

  const engine = { CanvasRenderer, compile: () => hydraTwoSurfaces }
  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  await assert.rejects(() => renderer.compile('fresh pipeline'), /reconcile copyTexture failed/)
  const remainingBackups = [...textures.keys()].filter(k => k.startsWith('_hydra_surface_backup_'))
  assert.deepEqual(remainingBackups, [], 'all backups must be destroyed when reconcileSurfaceFormats backup fails')
  assert.equal(renderer.pipeline.surfaces.has('o0'), true, 'existing surface o0 must not be destroyed before all backups succeed')
  assert.equal(renderer.pipeline.surfaces.has('o1'), true, 'existing surface o1 must remain intact')
  assert.equal(destroyed.includes('global_o0_read'), false, 'global_o0_read must not be destroyed before all backups succeed')
})

test('compileWithHydraParity isolates per-texture destroyTexture throws when cleaning up multiple backups', async () => {
  const textures = new Map()
  const destroyed = []
  let firstDestroyFailed = false

  const hydraTwoSurfaces = {
    plans: [
      ...compiledPlan([{ op: 'hydra.src', args: { tex: { kind: 'output', name: 'o0' } }, from: null, temp: 0 }], 'o0').plans,
      ...compiledPlan([{ op: 'hydra.src', args: { tex: { kind: 'output', name: 'o1' } }, from: null, temp: 1 }], 'o1').plans
    ]
  }

  class CanvasRenderer {
    constructor() {
      this.pipeline = {
        graph: { textures: new Map() },
        backend: {
          textures,
          createTexture(name, spec) { textures.set(name, { ...spec }) },
          copyTexture() {},
          destroyTexture(name) {
            if (!firstDestroyFailed && name.startsWith('_hydra_surface_backup_')) {
              firstDestroyFailed = true
              throw new Error(`destroyTexture failed for ${name}`)
            }
            textures.delete(name)
            destroyed.push(name)
          }
        },
        surfaces: new Map(),
        createSurfaces() {
          for (const s of ['o0', 'o1']) {
            textures.set(`global_${s}_read`, { format: 'rgba16f', width: 4, height: 4 })
            textures.set(`global_${s}_write`, { format: 'rgba16f', width: 4, height: 4 })
            this.surfaces.set(s, { read: `global_${s}_read`, write: `global_${s}_write` })
          }
        }
      }
    }
    async compile() {
      throw new Error('compile failed after backups')
    }
  }

  const engine = { CanvasRenderer, compile: () => hydraTwoSurfaces }
  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()
  renderer.pipeline.createSurfaces()

  await assert.rejects(() => renderer.compile('fail compile'), /compile failed after backups/)
  assert.equal(destroyed.filter(k => k.startsWith('_hydra_surface_backup_')).length, 1, 'second backup must still be destroyed when first destroyTexture throws')
})

test('overlapping compileWithHydraParity calls restore original createSurfaces in both settlement orders without leaking stale keys', async () => {
  for (const settleOrder of ['first-then-second', 'second-then-first']) {
    const planO0 = compiledPlan([{ op: 'hydra.gradient', args: {}, from: null, temp: 0 }], 'o0')
    const planO1 = compiledPlan([{ op: 'hydra.gradient', args: {}, from: null, temp: 0 }], 'o1')

    let nextPlan = planO0
    const resolvers = []
    let origCalls = 0

    class ProtoPipeline {
      constructor() {
        this.graph = { textures: new Map(), passes: [] }
        this.backend = { textures: new Map(), destroyTexture() {} }
        this.surfaces = new Map()
      }
      createSurfaces() {
        origCalls += 1
      }
    }

    const originalCreateSurfaces = ProtoPipeline.prototype.createSurfaces

    class CanvasRenderer {
      constructor(sharedPipeline) {
        this.pipeline = sharedPipeline
      }
      async compile() {
        await new Promise(resolve => resolvers.push(resolve))
        return this.pipeline
      }
    }

    const engine = { CanvasRenderer, compile: () => nextPlan }
    installHydraCompiler(engine)
    const sharedPipeline = new ProtoPipeline()
    const renderer1 = new engine.CanvasRenderer(sharedPipeline)
    const renderer2 = new engine.CanvasRenderer(sharedPipeline)

    nextPlan = planO0
    const p1 = renderer1.compile('compile 1')
    nextPlan = planO1
    const p2 = renderer2.compile('compile 2')

    assert.equal(resolvers.length, 2)
    if (settleOrder === 'first-then-second') {
      resolvers[0]()
      await p1
      resolvers[1]()
      await p2
    } else {
      resolvers[1]()
      await p2
      resolvers[0]()
      await p1
    }

    assert.equal(
      sharedPipeline.createSurfaces,
      originalCreateSurfaces,
      `${settleOrder}: createSurfaces must be restored to the original method`
    )
    assert.equal(
      Object.prototype.hasOwnProperty.call(sharedPipeline, 'createSurfaces'),
      false,
      `${settleOrder}: prototype-inherited createSurfaces must not leave an own wrapper property`
    )

    sharedPipeline.graph.textures.clear()
    sharedPipeline.createSurfaces()
    assert.deepEqual(
      [...sharedPipeline.graph.textures.keys()],
      [],
      `${settleOrder}: subsequent createSurfaces() must not inject stale texture keys`
    )
    assert.equal(origCalls, 1)
  }
})

test('fused vec4 dynamic inputs create unique component uniform names and vec4f WGSL Params members', () => {
  const osc1 = { type: 'Oscillator', min: 0.1, max: 0.4, speed: 1 }
  const osc2 = { type: 'Oscillator', min: 0.6, max: 0.9, speed: 2 }

  // 1. Dynamic array elements on vec4 scale get distinct component-indexed uniform names.
  const arrayCompiled = compiledPlan([
    { op: 'hydra.gradient', args: {}, from: null, temp: 0 },
    { op: 'hydra.sum', args: { scale: [osc1, osc2, 1, 1] }, from: 0, temp: 1 }
  ])
  const arrayOut = buildHydraShaderOverrides(arrayCompiled)
  const arrBindings = arrayOut.uniformBindings[1]
  assert.equal(arrBindings.hydra_1_scale_0?.value, osc1, 'component 0 dynamic binding must not be overwritten')
  assert.equal(arrBindings.hydra_1_scale_1?.value, osc2, 'component 1 dynamic binding must have its own name')
  assert.match(arrayOut.shaderOverrides[1].sum.glsl, /vec4\(hydra_1_scale_0, hydra_1_scale_1, 1\.0, 1\.0\)/)
  assert.match(arrayOut.shaderOverrides[1].sum.wgsl, /hydra_1_scale_0:\s*f32,/)
  assert.match(arrayOut.shaderOverrides[1].sum.wgsl, /hydra_1_scale_1:\s*f32,/)

  // 2. Single dynamic vec4 value declares vec4f in WGSL Params matching _hydra_sum's vec4f parameter.
  const vecCompiled = compiledPlan([
    { op: 'hydra.gradient', args: {}, from: null, temp: 0 },
    { op: 'hydra.sum', args: { scale: osc1 }, from: 0, temp: 1 }
  ])
  const vecOut = buildHydraShaderOverrides(vecCompiled)
  assert.match(vecOut.shaderOverrides[1].sum.glsl, /uniform vec4 hydra_1_scale;/)
  assert.match(vecOut.shaderOverrides[1].sum.wgsl, /hydra_1_scale:\s*vec4f,/)
})

test('buildHydraShaderOverrides promotes downstream native targets in the same compile and skips demoted sources', () => {
  // 1. Fresh multi-plan compile: Hydra writes o0, native plan reads o0 -> writes o1.
  const freshMulti = {
    plans: [
      ...compiledPlan([{ op: 'hydra.gradient', args: {}, from: null, temp: 0 }], 'o0').plans,
      ...compiledPlan([{ op: 'synth.perlin', args: { tex: { kind: 'output', name: 'o0' } }, from: null, temp: 1 }], 'o1').plans
    ]
  }
  const fresh = buildHydraShaderOverrides(freshMulti, null)
  assert.deepEqual(fresh.outputSurfaces, ['o0', 'o1'], 'same-compile native consumer of Hydra o0 must promote o1')
  assert.equal(fresh.preserveSurfaces, undefined, 'an unread downstream native target o1 must not be preserved')

  // 2. Demoted-source recompile: o0 was previously Hydra-promoted, now overwritten by native synth.solid,
  // and plan 2 reads o0 natively into o1. Neither o0 nor o1 should be promoted.
  const demotedMulti = {
    plans: [
      ...compiledPlan([{ op: 'synth.solid', args: {}, from: null, temp: 0 }], 'o0').plans,
      ...compiledPlan([{ op: 'synth.perlin', args: { tex: { kind: 'output', name: 'o0' } }, from: null, temp: 1 }], 'o1').plans
    ]
  }
  const previousPromoted = new Map([['o0', { format: 'rgba8' }]])
  const demoted = buildHydraShaderOverrides(demotedMulti, previousPromoted)
  assert.deepEqual(demoted.outputSurfaces, [], 'demoted native source o0 must not promote o1')
  assert.equal(demoted.preserveSurfaces, undefined, 'demoted native source o0 must not preserve o1')

  // 3. Same-compile overwrite demotion: Hydra writes o0, then native synth.solid overwrites o0
  // without reading a promoted surface, then native synth.perlin reads o0 -> writes o1.
  // o1 must not inherit Hydra promotion once o0's last writer is native.
  const sameCompileOverwrite = {
    plans: [
      ...compiledPlan([{ op: 'hydra.gradient', args: {}, from: null, temp: 0 }], 'o0').plans,
      ...compiledPlan([{ op: 'synth.solid', args: {}, from: null, temp: 1 }], 'o0').plans,
      ...compiledPlan([{ op: 'synth.perlin', args: { tex: { kind: 'output', name: 'o0' } }, from: null, temp: 2 }], 'o1').plans
    ]
  }
  const overwritten = buildHydraShaderOverrides(sameCompileOverwrite, null)
  assert.deepEqual(overwritten.outputSurfaces, ['o0'], 'native overwrite of o0 must stop downstream o1 promotion')
  assert.equal(overwritten.preserveSurfaces, undefined, 'native overwrite of o0 must not preserve o1')
})

test('compileWithHydraParity serializes overlapping compiles per renderer so queued compiles match sequential promotion and backups', async () => {
  const textures = new Map([
    ['global_o0_read', { format: 'rgba16f', width: 4, height: 4, value: 'initial' }],
    ['global_o0_write', { format: 'rgba16f', width: 4, height: 4, value: 'initial' }],
    ['global_o1_read', { format: 'rgba16f', width: 4, height: 4, value: 'initial' }],
    ['global_o1_write', { format: 'rgba16f', width: 4, height: 4, value: 'initial' }]
  ])
  const observedCreateSurfaces = []
  const pipeline = {
    graph: { textures: new Map(), passes: [] },
    surfaces: new Map([
      ['o0', { read: 'global_o0_read', write: 'global_o0_write' }],
      ['o1', { read: 'global_o1_read', write: 'global_o1_write' }]
    ]),
    backend: {
      getName: () => 'WebGL2',
      textures,
      createTexture(name, spec) {
        textures.set(name, { ...spec, value: null })
      },
      copyTexture(src, dst) {
        const s = textures.get(src)
        const d = textures.get(dst)
        if (s && d) d.value = s.value
      },
      destroyTexture(name) {
        textures.delete(name)
      }
    },
    createSurfaces() {
      const formats = {}
      for (const s of ['o0', 'o1']) {
        const fmt = this.graph.textures.get(`global_${s}`)?.format || 'rgba16f'
        formats[s] = fmt
        textures.set(`global_${s}_read`, { format: fmt, width: 4, height: 4, value: textures.get(`global_${s}_read`)?.value ?? null })
        textures.set(`global_${s}_write`, { format: fmt, width: 4, height: 4, value: null })
        this.surfaces.set(s, { read: `global_${s}_read`, write: `global_${s}_write` })
      }
      observedCreateSurfaces.push(formats)
    }
  }

  let releaseFirst
  class CanvasRenderer {
    constructor() {
      this.pipeline = pipeline
      this._queue = null
    }
    compile(source) {
      const run = async () => {
        if (source === 'FAIL_FIRST') {
          throw new Error('first compile rejected')
        }
        if (source === 'HYDRA_A') {
          await new Promise(resolve => { releaseFirst = resolve })
          this.pipeline.graph.textures = new Map()
          this.pipeline.createSurfaces()
          return this.pipeline
        }
        this.pipeline.graph.textures = new Map()
        this.pipeline.createSurfaces()
        return this.pipeline
      }
      const pending = this._queue ? this._queue.then(run, run) : run()
      this._queue = pending
      pending.then(
        () => { if (this._queue === pending) this._queue = null },
        () => { if (this._queue === pending) this._queue = null }
      )
      return pending
    }
  }

  const engine = {
    CanvasRenderer,
    compile(source) {
      if (source === 'HYDRA_A') {
        return compiledPlan([{ op: 'hydra.solid', args: {}, from: null, temp: 0 }], 'o0')
      }
      if (source === 'NATIVE_B') {
        return compiledPlan([{ op: 'filter.invert', args: { tex: { kind: 'output', name: 'o0' } }, from: null, temp: 0 }], 'o1')
      }
      return compiledPlan([{ op: 'hydra.solid', args: {}, from: null, temp: 0 }], 'o0')
    }
  }

  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  const pA = renderer.compile('HYDRA_A')
  const pB = renderer.compile('NATIVE_B')
  assert.equal(typeof releaseFirst, 'function', 'first compile must start immediately')
  releaseFirst()
  await pA
  await pB

  assert.deepEqual(
    observedCreateSurfaces[0],
    { o0: 'rgba8', o1: 'rgba16f' },
    'compileA createSurfaces must observe compileA surface specs rather than queued compileB'
  )
  assert.equal(
    textures.get('global_o0_read').format,
    'rgba8',
    'o0 must remain promoted to rgba8 while read by queued native compileB'
  )
  assert.equal(
    textures.get('global_o1_read').format,
    'rgba8',
    'queued native compileB reading Hydra-promoted o0 must promote o1 to rgba8'
  )

  // A rejected first compile must not block or poison a queued second compile.
  const pFail = renderer.compile('FAIL_FIRST')
  const pOk = renderer.compile('HYDRA_AFTER_FAIL')
  await assert.rejects(() => pFail, /first compile rejected/)
  assert.equal(await pOk, pipeline)
  assert.equal(textures.get('global_o0_read').format, 'rgba8')
})

test('compileWithHydraParity serializes queued Hydra-then-Hydra compiles on the same renderer preserving read surface data and formats', async () => {
  const textures = new Map([
    ['global_o0_read', { format: 'rgba16f', width: 4, height: 4, value: 'initial-o0' }],
    ['global_o0_write', { format: 'rgba16f', width: 4, height: 4, value: null }],
    ['global_o1_read', { format: 'rgba16f', width: 4, height: 4, value: 'initial-o1' }],
    ['global_o1_write', { format: 'rgba16f', width: 4, height: 4, value: null }]
  ])
  const observedCreateSurfaces = []
  const pipeline = {
    graph: { textures: new Map(), passes: [] },
    surfaces: new Map([
      ['o0', { read: 'global_o0_read', write: 'global_o0_write' }],
      ['o1', { read: 'global_o1_read', write: 'global_o1_write' }]
    ]),
    backend: {
      getName: () => 'WebGL2',
      textures,
      createTexture(name, spec) {
        textures.set(name, { ...spec, value: null })
      },
      copyTexture(src, dst) {
        const s = textures.get(src)
        const d = textures.get(dst)
        if (s && d) d.value = s.value
      },
      destroyTexture(name) {
        textures.delete(name)
      }
    },
    createSurfaces() {
      const formats = {}
      for (const s of ['o0', 'o1']) {
        const fmt = this.graph.textures.get(`global_${s}`)?.format || 'rgba16f'
        formats[s] = fmt
        const existing = textures.get(`global_${s}_read`)
        if (!existing || existing.format !== fmt) {
          textures.set(`global_${s}_read`, { format: fmt, width: 4, height: 4, value: null })
          textures.set(`global_${s}_write`, { format: fmt, width: 4, height: 4, value: null })
          this.surfaces.set(s, { read: `global_${s}_read`, write: `global_${s}_write` })
        }
      }
      observedCreateSurfaces.push(formats)
    }
  }

  let releaseFirst
  class CanvasRenderer {
    constructor() {
      this.pipeline = pipeline
      this._queue = null
    }
    compile(source) {
      const run = async () => {
        if (source === 'HYDRA_FIRST') {
          await new Promise(resolve => { releaseFirst = resolve })
          this.pipeline.graph.textures = new Map()
          this.pipeline.createSurfaces()
          // Simulate frame rendered onto promoted o0 before queued second compile runs.
          textures.get('global_o0_read').value = 'hydra-frame-1'
          return this.pipeline
        }
        this.pipeline.graph.textures = new Map()
        this.pipeline.createSurfaces()
        return this.pipeline
      }
      const pending = this._queue ? this._queue.then(run, run) : run()
      this._queue = pending
      pending.then(
        () => { if (this._queue === pending) this._queue = null },
        () => { if (this._queue === pending) this._queue = null }
      )
      return pending
    }
  }

  const engine = {
    CanvasRenderer,
    compile(source) {
      if (source === 'HYDRA_FIRST') {
        return compiledPlan([{ op: 'hydra.solid', args: {}, from: null, temp: 0 }], 'o0')
      }
      return compiledPlan([{ op: 'hydra.src', args: { tex: { kind: 'output', name: 'o0' } }, from: null, temp: 0 }], 'o1')
    }
  }

  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  const p1 = renderer.compile('HYDRA_FIRST')
  const p2 = renderer.compile('HYDRA_SECOND')
  assert.equal(typeof releaseFirst, 'function', 'first Hydra compile must start immediately')
  releaseFirst()
  await p1
  await p2

  assert.deepEqual(
    observedCreateSurfaces,
    [
      { o0: 'rgba8', o1: 'rgba16f' },
      { o0: 'rgba8', o1: 'rgba8' }
    ],
    'first Hydra compile must observe its own surface specs and queued second Hydra compile must retain o0 while promoting o1'
  )
  assert.equal(textures.get('global_o0_read').format, 'rgba8')
  assert.equal(textures.get('global_o0_read').value, 'hydra-frame-1', 'queued second Hydra compile must preserve o0 read data')
  assert.equal(textures.get('global_o1_read').format, 'rgba8')
})

test('native overwrite followed by native read retires Hydra promotion across installHydraCompiler and later compiles', async () => {
  function singlePlan(op, output, args = {}, temp = 0) {
    return {
      plans: [{
        chain: [
          { op, args, from: null, temp },
          { op: '_write', args: { tex: { kind: 'output', name: output } }, from: temp, temp: temp + 1, builtin: true }
        ],
        write: { kind: 'output', name: output }
      }]
    }
  }

  const initialHydra = singlePlan('hydra.gradient', 'o0', { speed: 0 })
  const overwriteThenRead = {
    plans: [
      ...singlePlan('synth.solid', 'o0').plans,
      ...singlePlan('synth.perlin', 'o1', { tex: { kind: 'output', name: 'o0' } }, 2).plans
    ]
  }
  const laterRead = singlePlan('synth.perlin', 'o2', { tex: { kind: 'output', name: 'o0' } })
  const readBeforeOverwrite = {
    plans: [
      ...singlePlan('synth.perlin', 'o1', { tex: { kind: 'output', name: 'o0' } }, 0).plans,
      ...singlePlan('synth.solid', 'o0', {}, 2).plans
    ]
  }
  const implicitFeedback = singlePlan('hydra.prev', 'o0')

  function createHarness() {
    const pipeline = {
      graph: { textures: new Map(), passes: [] },
      surfaces: new Map(),
      backend: {
        textures: new Map(),
        getName() { return 'WebGL2' },
        createTexture(name, spec) { this.textures.set(name, { ...spec }) },
        destroyTexture(name) { this.textures.delete(name) },
        copyTexture() {}
      },
      createSurfaces() {
        for (const surface of ['o0', 'o1', 'o2']) {
          const format = this.graph.textures.get(`global_${surface}`)?.format || 'rgba16f'
          const read = `global_${surface}_read`
          const write = `global_${surface}_write`
          this.backend.textures.set(read, { format, width: 1, height: 1 })
          this.backend.textures.set(write, { format, width: 1, height: 1 })
          this.surfaces.set(surface, { read, write })
        }
      }
    }
    class CanvasRenderer {
      constructor() { this.pipeline = pipeline }
      async compile() {
        this.pipeline.graph.textures = new Map()
        this.pipeline.createSurfaces()
        return this.pipeline
      }
    }
    const engine = { CanvasRenderer, compile(source) { return source } }
    installHydraCompiler(engine)
    const renderer = new engine.CanvasRenderer()
    const formats = () => Object.fromEntries(
      [...pipeline.surfaces].map(([name, state]) => [name, pipeline.backend.textures.get(state.read).format])
    )
    return { renderer, formats }
  }

  // Case 1: Native overwrite followed by native read retires promotion completely.
  const plannerDemoted = buildHydraShaderOverrides(overwriteThenRead, new Map([['o0', { format: 'rgba8' }]]))
  assert.deepEqual(plannerDemoted.outputSurfaces, [])
  assert.equal(plannerDemoted.retainSurfaces, undefined)

  const h1 = createHarness()
  await h1.renderer.compile(initialHydra)
  assert.equal(h1.formats().o0, 'rgba8')

  await h1.renderer.compile(overwriteThenRead)
  assert.equal(h1.formats().o0, 'rgba16f', 'native overwrite must retire previous Hydra promotion')
  assert.equal(h1.formats().o1, 'rgba16f', 'native consumer after native overwrite must stay rgba16f')

  await h1.renderer.compile(laterRead)
  assert.equal(h1.formats().o0, 'rgba16f')
  assert.equal(h1.formats().o2, 'rgba16f', 'later native read must not revive retired Hydra promotion')

  // Case 2: Legitimate read-before-write retains previous Hydra contents and promotes consumer.
  const h2 = createHarness()
  await h2.renderer.compile(initialHydra)
  assert.equal(h2.formats().o0, 'rgba8')
  await h2.renderer.compile(readBeforeOverwrite)
  assert.equal(h2.formats().o0, 'rgba8', 'read-before-write must retain previous Hydra surface for the reader')
  assert.equal(h2.formats().o1, 'rgba8', 'consumer reading before overwrite must inherit Hydra promotion')

  // Case 3: Implicit prev feedback preserves Hydra promotion.
  const h3 = createHarness()
  await h3.renderer.compile(initialHydra)
  await h3.renderer.compile(implicitFeedback)
  assert.equal(h3.formats().o0, 'rgba8', 'prev feedback must preserve Hydra promotion')
})


function surfaceEnvironment({ backend = 'WebGL2', surfaces = ['o0', 'o1'], initialFormats = {} } = {}) {
  const textures = new Map()
  for (const surface of surfaces) {
    const format = initialFormats[surface] || 'rgba16f'
    textures.set(`global_${surface}_read`, { format, width: 4, height: 4, value: `prior-${surface}` })
    textures.set(`global_${surface}_write`, { format, width: 4, height: 4, value: null })
  }
  const pipeline = {
    graph: { textures: new Map(), passes: [] },
    surfaces: new Map(surfaces.map(surface => [surface, {
      read: `global_${surface}_read`,
      write: `global_${surface}_write`
    }])),
    backend: {
      getName: () => backend,
      textures,
      createTexture(name, spec) {
        textures.set(name, { ...spec, value: null })
      },
      copyTexture(src, dst) {
        const from = textures.get(src)
        const to = textures.get(dst)
        if (from && to) to.value = from.value
      },
      destroyTexture(name) {
        textures.delete(name)
      }
    },
    createSurfaces() {
      for (const surface of surfaces) {
        const format = this.graph.textures.get(`global_${surface}`)?.format || 'rgba16f'
        const read = `global_${surface}_read`
        const write = `global_${surface}_write`
        const existing = textures.get(read)
        if (!existing || existing.format !== format) {
          textures.set(read, { format, width: 4, height: 4, value: null })
          textures.set(write, { format, width: 4, height: 4, value: null })
          this.surfaces.set(surface, { read, write })
        }
      }
    }
  }
  const formats = () => Object.fromEntries(
    surfaces.map(surface => [surface, textures.get(`global_${surface}_read`)?.format]))
  const values = () => Object.fromEntries(
    surfaces.map(surface => [surface, textures.get(`global_${surface}_read`)?.value]))
  const specs = () => Object.fromEntries(
    surfaces.map(surface => [surface, pipeline.graph.textures.get(`global_${surface}`)?.format]))
  return { pipeline, textures, formats, values, specs }
}

function surfaceEngine(plans, environment) {
  class CanvasRenderer {
    constructor() {
      this.pipeline = null
    }
    async compile() {
      if (!this.pipeline) this.pipeline = environment.pipeline
      this.pipeline.graph.textures = new Map()
      this.pipeline.createSurfaces()
      return this.pipeline
    }
  }
  return { CanvasRenderer, compile(source) { return plans[source] } }
}

const SURFACE_PLANS = {
  HYDRA_O0: compiledPlan([{ op: 'hydra.gradient', args: { speed: 0 }, from: null, temp: 0 }], 'o0'),
  READ_O1: compiledPlan([{
    op: '_read',
    args: { tex: { kind: 'output', name: 'o0' } },
    from: null,
    temp: 0,
    builtin: true
  }], 'o1'),
  NATIVE_READ_O1: compiledPlan([{
    op: 'filter.blur',
    args: { tex: { kind: 'output', name: 'o0' } },
    from: null,
    temp: 0
  }], 'o1'),
  SELF_BUILTIN: compiledPlan([
    { op: '_read', args: { tex: { kind: 'output', name: 'o0' } }, from: null, temp: 0, builtin: true },
    { op: 'hydra.invert', args: { amount: 1 }, from: 0, temp: 1 }
  ], 'o0'),
  SELF_NATIVE: compiledPlan([
    { op: 'filter.blur', args: { tex: { kind: 'output', name: 'o0' } }, from: null, temp: 0 },
    { op: 'hydra.invert', args: { amount: 1 }, from: 0, temp: 1 }
  ], 'o0')
}

test('promotes an unread downstream write target of a Hydra-promoted surface to rgba8 on WebGPU', async () => {
  const plans = { HYDRA_O0: SURFACE_PLANS.HYDRA_O0, READ_O1: SURFACE_PLANS.READ_O1 }
  const environment = surfaceEnvironment({ backend: 'WebGPU' })
  const engine = surfaceEngine(plans, environment)
  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  await renderer.compile('HYDRA_O0')
  await renderer.compile('READ_O1')

  const compiled = { plans: [...SURFACE_PLANS.HYDRA_O0.plans, ...SURFACE_PLANS.READ_O1.plans] }
  const planner = buildHydraShaderOverrides(compiled, new Map([['o0', { format: 'rgba8' }]]))
  assert.deepEqual(planner.outputSurfaces, ['o0', 'o1'], 'unread downstream target o1 must be promoted')
  assert.equal(planner.preserveSurfaces, undefined, 'unread downstream target o1 must not be preserved')

  assert.deepEqual(environment.formats(), { o0: 'rgba8', o1: 'rgba8' }, 'WebGPU must promote o1 on compile')
  assert.deepEqual(environment.specs(), { o0: 'rgba8', o1: 'rgba8' }, 'WebGPU graph specs must promote o1 on compile')

  // A downstream plan that reads its own destination still preserves it.
  const readModifyWrite = buildHydraShaderOverrides({
    plans: [
      ...SURFACE_PLANS.HYDRA_O0.plans,
      ...compiledPlan([
        { op: '_read', args: { tex: { kind: 'output', name: 'o0' } }, from: null, temp: 0, builtin: true },
        { op: 'filter.blur', args: { tex: { kind: 'output', name: 'o1' } }, from: 0, temp: 1 }
      ], 'o1').plans
    ]
  }, new Map([['o0', { format: 'rgba8' }]]))
  assert.deepEqual(
    readModifyWrite.preserveSurfaces,
    ['o1'],
    'a downstream plan that reads its own destination must preserve it'
  )

  // Recompile from rgba16f destinations: o1 must migrate to rgba8 again.
  environment.textures.set('global_o0_read', { format: 'rgba16f', width: 4, height: 4, value: 'prior-o0' })
  environment.textures.set('global_o1_read', { format: 'rgba16f', width: 4, height: 4, value: 'prior-o1' })
  await renderer.compile('READ_O1')
  assert.deepEqual(environment.formats(), { o0: 'rgba8', o1: 'rgba8' }, 'WebGPU must promote o1 on recompile')
  assert.deepEqual(environment.specs(), { o0: 'rgba8', o1: 'rgba8' }, 'WebGPU graph specs must promote o1 on recompile')
})

test('promotes an unread downstream target read natively from a Hydra-promoted surface on WebGPU', async () => {
  const plans = { HYDRA_O0: SURFACE_PLANS.HYDRA_O0, NATIVE_READ_O1: SURFACE_PLANS.NATIVE_READ_O1 }
  const environment = surfaceEnvironment({ backend: 'WebGPU' })
  const engine = surfaceEngine(plans, environment)
  installHydraCompiler(engine)
  const renderer = new engine.CanvasRenderer()

  await renderer.compile('HYDRA_O0')
  await renderer.compile('NATIVE_READ_O1')

  const planner = buildHydraShaderOverrides(
    { plans: [...SURFACE_PLANS.HYDRA_O0.plans, ...SURFACE_PLANS.NATIVE_READ_O1.plans] },
    new Map([['o0', { format: 'rgba8' }]])
  )
  assert.deepEqual(planner.outputSurfaces, ['o0', 'o1'])
  assert.equal(planner.preserveSurfaces, undefined, 'o1 is never read and must not be preserved')
  assert.deepEqual(environment.formats(), { o0: 'rgba8', o1: 'rgba8' })
})

test('preserves a Hydra output read through a builtin _read step during format migration', async () => {
  const plans = { SELF_BUILTIN: SURFACE_PLANS.SELF_BUILTIN }
  const planner = buildHydraShaderOverrides(plans.SELF_BUILTIN, new Map([['o0', { format: 'rgba16f' }]]))
  assert.deepEqual(planner.outputSurfaces, ['o0'])
  assert.deepEqual(planner.preserveSurfaces, ['o0'], 'builtin _read of the write target must preserve it')

  const webgl = surfaceEnvironment({ backend: 'WebGL2', surfaces: ['o0'], initialFormats: { o0: 'rgba16f' } })
  webgl.textures.get('global_o0_read').value = 'NATIVE_IMAGE'
  const webglEngine = surfaceEngine(plans, webgl)
  installHydraCompiler(webglEngine)
  await new webglEngine.CanvasRenderer().compile('SELF_BUILTIN')
  assert.deepEqual(webgl.formats(), { o0: 'rgba8' }, 'WebGL2 must promote the migrated surface')
  assert.deepEqual(webgl.values(), { o0: 'NATIVE_IMAGE' }, 'WebGL2 migration must restore the backed-up contents')

  const webgpu = surfaceEnvironment({ backend: 'WebGPU', surfaces: ['o0'], initialFormats: { o0: 'rgba16f' } })
  webgpu.textures.get('global_o0_read').value = 'NATIVE_IMAGE'
  const webgpuEngine = surfaceEngine(plans, webgpu)
  installHydraCompiler(webgpuEngine)
  await new webgpuEngine.CanvasRenderer().compile('SELF_BUILTIN')
  assert.deepEqual(webgpu.formats(), { o0: 'rgba16f' }, 'WebGPU must retain the preserved format')
  assert.deepEqual(webgpu.values(), { o0: 'NATIVE_IMAGE' }, 'WebGPU must retain the preserved contents')
})

test('preserves a Hydra output read through a native step during format migration', async () => {
  const plans = { SELF_NATIVE: SURFACE_PLANS.SELF_NATIVE }
  const planner = buildHydraShaderOverrides(plans.SELF_NATIVE, new Map([['o0', { format: 'rgba16f' }]]))
  assert.deepEqual(planner.outputSurfaces, ['o0'])
  assert.deepEqual(planner.preserveSurfaces, ['o0'], 'native read of the write target must preserve it')

  const webgl = surfaceEnvironment({ backend: 'WebGL2', surfaces: ['o0'], initialFormats: { o0: 'rgba16f' } })
  webgl.textures.get('global_o0_read').value = 'NATIVE_IMAGE'
  const webglEngine = surfaceEngine(plans, webgl)
  installHydraCompiler(webglEngine)
  await new webglEngine.CanvasRenderer().compile('SELF_NATIVE')
  assert.deepEqual(webgl.formats(), { o0: 'rgba8' })
  assert.deepEqual(webgl.values(), { o0: 'NATIVE_IMAGE' })
})

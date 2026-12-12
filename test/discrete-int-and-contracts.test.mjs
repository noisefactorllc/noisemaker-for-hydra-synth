import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildHydraShaderOverrides,
  installHydraCompiler,
} from '../src/engine/fuseHydraPlan.js'
import {
  glslTypeToWgsl,
  translateFusedProgram,
} from '../src/engine/wgslTranslate.js'
import { registerAllHydraEffects } from '../src/engine/portHydraEffects.js'

test('fuseHydraPlan coerces int literals via Math.round, canonicalizes -0 to 0, clamps after rounding, and rejects |x| >= 2^24', async () => {
  const { coerceHydraIntLiteral } = await import('../src/engine/fuseHydraPlan.js')

  assert.equal(coerceHydraIntLiteral(-0, { type: 'int', name: 'k' }), '0')
  assert.equal(coerceHydraIntLiteral(-0.4, { type: 'int', name: 'k' }), '0')
  assert.equal(coerceHydraIntLiteral(2.5, { type: 'int', name: 'k' }), '3')
  assert.equal(coerceHydraIntLiteral(-2.5, { type: 'int', name: 'k' }), '-2')
  // Round before clamp (F11 rule 3c A)
  assert.equal(coerceHydraIntLiteral(2.5, { type: 'int', name: 'k', min: 0, max: 2 }), '2')
  assert.equal(coerceHydraIntLiteral(-2.5, { type: 'int', name: 'k', min: -1, max: 10 }), '-1')
  assert.equal(coerceHydraIntLiteral(16777215, { type: 'int', name: 'k' }), '16777215')
  assert.equal(coerceHydraIntLiteral(-16777215, { type: 'int', name: 'k' }), '-16777215')
  assert.equal(coerceHydraIntLiteral(4.5, { type: 'uint', name: 'u' }), '5u')

  for (const bad of [16777216, -16777216, 16777215.5, -16777215.6, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.throws(
      () => coerceHydraIntLiteral(bad, { type: 'int', name: 'k' }),
      /2\^24|finite|integer/i,
      `expected rejection for ${bad}`,
    )
  }
  assert.throws(
    () => coerceHydraIntLiteral(-1, { type: 'uint', name: 'u' }),
    /non-negative|unsigned/i,
  )
})

test('fuseHydraPlan validates a resolved frame value after clamping, and recognizes int frame functions', async () => {
  const { coerceHydraIntLiteral, isRuntimeIntegerFunction } = await import('../src/engine/fuseHydraPlan.js')

  assert.equal(coerceHydraIntLiteral(2e7, { type: 'int', name: 'k', min: 0, max: 100 }, true), '100')
  assert.equal(coerceHydraIntLiteral(-2e7, { type: 'int', name: 'k', min: -1, max: 10 }, true), '-1')
  assert.equal(coerceHydraIntLiteral(2.5, { type: 'int', name: 'k', min: 0, max: 2 }, true), '2')
  assert.throws(
    () => coerceHydraIntLiteral(2e7, { type: 'int', name: 'k', min: 0, max: 100 }),
    /2\^24/,
  )
  assert.throws(
    () => coerceHydraIntLiteral(16777215.5, { type: 'int', name: 'k' }, true),
    /2\^24/,
  )

  const frameFunction = { fn: () => 1, min: 0, max: 100 }
  assert.equal(isRuntimeIntegerFunction(frameFunction, { type: 'int' }), true)
  assert.equal(isRuntimeIntegerFunction(frameFunction, { type: 'float' }), false)
  assert.equal(isRuntimeIntegerFunction(3, { type: 'int' }), false)
  assert.equal(isRuntimeIntegerFunction({ fn: 1 }, { type: 'int' }), false)
})

test('fuseHydraPlan binds a type:int frame function as a dynamic integer uniform', async () => {
  const { EFFECTS, buildHydraShaderOverrides } = await import('../src/engine/fuseHydraPlan.js')
  const base = EFFECTS.get('solid')
  const probe = {
    ...base,
    name: 'w25IntFrameProbe',
    inputs: [...base.inputs, { name: 'k', type: 'int', min: 0, max: 100 }]
  }
  EFFECTS.set(probe.name, probe)
  try {
    const fn = () => 7
    const compiled = {
      plans: [{
        write: { name: 'o0' },
        chain: [
          { temp: 0, op: 'hydra.w25IntFrameProbe', args: { color: [1, 0, 0, 1], k: { fn, min: 0, max: 100 } } },
          { temp: 1, op: '_write', builtin: true, from: 0, args: { tex: { kind: 'output', name: 'o0' } } }
        ]
      }]
    }
    const hydrated = buildHydraShaderOverrides(compiled)
    const override = hydrated.shaderOverrides[0]?.w25IntFrameProbe
    assert.ok(override, 'the fused override should exist for the probe effect')
    const binding = hydrated.uniformBindings[0]?.hydra_0_k
    assert.ok(binding, 'the int frame function should become a dynamic uniform binding')
    assert.equal(binding.value.fn, fn)
    assert.equal(binding.value.min, 0)
    assert.equal(binding.value.max, 100)
    assert.equal(binding.min, 0)
    assert.equal(binding.max, 100)
    assert.equal(binding.type, 'int')
    assert.match(override.glsl, /uniform int hydra_0_k;/)
    assert.match(override.wgsl, /hydra_0_k:\s*i32/)
  } finally {
    EFFECTS.delete(probe.name)
  }
})

test('fuseHydraPlan emits precision highp int and fuses 2.x inline Hydra src starters without failing on upstream native nodes', () => {
  const compiled = {
    plans: [{
      write: { name: 'o0' },
      chain: [
        { temp: 0, op: 'synth.noise', args: {} },
        { temp: 1, op: 'hydra.hydraOsc', from: 0, inlineStarter: true, args: { frequency: 60, sync: 0.1, offset: 0 } },
        { temp: 2, op: '_write', builtin: true, from: 1, args: { tex: { kind: 'output', name: 'o0' } } },
      ],
    }],
  }
  const hydra = buildHydraShaderOverrides(compiled)
  const override = hydra.shaderOverrides[1]?.osc
  assert.ok(override?.glsl, 'inline Hydra src starter should fuse cleanly despite native upstream node')
  assert.equal(override.glsl.includes('precision highp int;'), true)
  assert.ok(override.wgsl, 'inline Hydra src starter should translate to WGSL')
})

test('installHydraCompiler bypasses 2.x fusion for shaders 1/1.0/1.0.353 programs', async () => {
  let globalCompileCalls = 0
  let superCompileCalls = []
  class FakeCanvasRenderer {
    async compile (source, options) {
      superCompileCalls.push({ source, options })
      return { graph: { passes: [] } }
    }
  }
  const fakeEngine = {
    CanvasRenderer: FakeCanvasRenderer,
    compile () {
      globalCompileCalls++
      throw new Error('must not call 2.x global engine.compile on shaders 1* programs')
    },
  }
  installHydraCompiler(fakeEngine)
  const renderer = new FakeCanvasRenderer()

  for (const pragma of ['shaders 1', 'shaders 1.0', 'shaders 1.0.353']) {
    await renderer.compile(`search synth\n${pragma}\nnoise().write(o0)`, { tag: pragma })
  }
  assert.equal(globalCompileCalls, 0)
  assert.equal(superCompileCalls.length, 3)
  assert.equal(superCompileCalls[0].options.shaderOverrides, undefined)
})

test('wgslTranslate maps int, uint, ivec, uvec, and bool uniform types cleanly', () => {
  assert.equal(glslTypeToWgsl('int'), 'i32')
  assert.equal(glslTypeToWgsl('uint'), 'u32')
  assert.equal(glslTypeToWgsl('ivec2'), 'vec2i')
  assert.equal(glslTypeToWgsl('ivec3'), 'vec3i')
  assert.equal(glslTypeToWgsl('ivec4'), 'vec4i')
  assert.equal(glslTypeToWgsl('uvec2'), 'vec2u')
  assert.equal(glslTypeToWgsl('uvec3'), 'vec3u')
  assert.equal(glslTypeToWgsl('uvec4'), 'vec4u')
  assert.equal(glslTypeToWgsl('bool'), 'bool')

  const glsl = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 resolution;
uniform float time;
uniform sampler2D prevBuffer;
uniform int hydra_0_steps;
out vec4 fragColor;
vec4 _hydra_node_0(vec2 _st) { return vec4(float(hydra_0_steps)); }
void main() { vec2 _st = vec2(gl_FragCoord.x, resolution.y - gl_FragCoord.y) / resolution.xy; fragColor = _hydra_node_0(_st); }
`
  const wgsl = translateFusedProgram(glsl, {
    textureInputs: [],
    uniformNames: ['hydra_0_steps'],
    uniformTypes: { hydra_0_steps: 'int' },
  })
  assert.equal(wgsl.includes('hydra_0_steps: i32,'), true)
  assert.equal(wgsl.includes('params.hydra_0_steps'), true)
})

test('registerAllHydraEffects marks surface globals with unset black and ui.category input', () => {
  const registered = new Map()
  const mockEngine = {
    Effect: class { constructor (spec) { Object.assign(this, spec) } },
    registerEffect (id, inst) { registered.set(id, inst) },
    registerOp () {},
    registerStarterOps () {},
    isStarterEffect ({ instance }) { return instance.starter === true },
  }
  registerAllHydraEffects(mockEngine)
  const blend = registered.get('hydra/blend')
  assert.ok(blend, 'hydra/blend should be registered')
  assert.equal(blend.globals.tex.unset, 'black')
  assert.equal(blend.globals.tex.ui.category, 'input')
  assert.equal(blend.starter, false)
  assert.equal(blend.shaders.blend.glsl.includes('precision highp int;'), true)
  const osc = registered.get('hydra/osc')
  assert.equal(osc.starter, true)
})

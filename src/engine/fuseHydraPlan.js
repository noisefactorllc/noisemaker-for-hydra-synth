import glslFunctions from '../glsl/glsl-functions.js'
import utilityGlsl from '../glsl/utility-functions.js'
import { translateFusedProgram } from './wgslTranslate.js'
import { hydraPassTextureInputs } from './portHydraEffects.js'
import {
  hydraGlslBody,
  isExecutableHydraEffect
} from './hydraGlsl.js'

export const EFFECTS = new Map(
  glslFunctions()
    .filter(isExecutableHydraEffect)
    .map(effect => [effect.name, effect])
)
const INSTALLED = Symbol('hydraCompilerInstalled')
const PROMOTED_SURFACES = new WeakMap()
const CREATE_SURFACES_WRAPPERS = new WeakMap()
const COMPILE_QUEUES = new WeakMap()
let surfaceBackupIndex = 0
// Hydra output surfaces are 8-bit, like legacy Hydra's output framebuffers
// (regl textures with the default uint8 type): every write rounds to 8 bits,
// so a chain that reads its own output (src(o0) feedback) rounds each frame
// exactly as legacy Hydra does. A float surface keeps the unrounded value and
// settles one step away over a converging feedback sequence.
const HYDRA_SURFACE_SPEC = Object.freeze({
  width: 'screen',
  height: 'screen',
  format: 'rgba8',
  usage: ['render', 'sample', 'copySrc', 'copyDst']
})

const LEADING_ARGUMENTS = {
  src: [{ type: 'vec2', name: '_st' }],
  coord: [{ type: 'vec2', name: '_st' }],
  color: [{ type: 'vec4', name: '_c0' }],
  combine: [
    { type: 'vec4', name: '_c0' },
    { type: 'vec4', name: '_c1' }
  ],
  combineCoord: [
    { type: 'vec2', name: '_st' },
    { type: 'vec4', name: '_c0' }
  ]
}

function effectName(step) {
  if (!step.op.startsWith('hydra.')) return null
  const name = step.op.slice('hydra.'.length)
  return name === 'hydraOsc' ? 'osc' : name
}

function isTextureInput(_effect, input) {
  return input.type === 'sampler2D'
}

function textureArgumentName(effect) {
  const sampler = (effect.inputs || []).find(input => isTextureInput(effect, input))
  if (sampler) return sampler.name
  if (effect.type === 'combine' || effect.type === 'combineCoord') return 'tex'
  return null
}

export const DISCRETE_INT_LIMIT = 16777216 // 2^24 exact binary32 integer bound

// 2.x admits a `type: "int"` parameter bound to a frame function: the engine
// evaluates it every frame and validates the resolved value, so the port must
// bind it as a dynamic uniform instead of folding it into a literal. Fused
// plans are 2.x only; `shaders 1` programs bypass fusion (hasLegacyShadersPragma).
export function isRuntimeIntegerFunction(value, spec) {
  return spec?.type === 'int' && typeof value?.fn === 'function'
}

export function coerceHydraIntLiteral(value, input = {}, validateClampedResult = false) {
  const unsigned = input.type === 'uint'
  const name = input.name || 'int'
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`Hydra integer input '${name}' must be a finite number`)
  }
  let rounded = Math.round(value)
  // Authored values are checked before clamping; a resolved frame value is
  // checked after it, because only the clamped result is uploaded.
  if (!validateClampedResult &&
      (Math.abs(value) >= DISCRETE_INT_LIMIT || Math.abs(rounded) >= DISCRETE_INT_LIMIT)) {
    throw new RangeError(`Hydra integer input '${name}' must satisfy |value| < 2^24`)
  }
  if (input.min !== undefined && rounded < input.min) rounded = input.min
  if (input.max !== undefined && rounded > input.max) rounded = input.max
  if (Math.abs(rounded) >= DISCRETE_INT_LIMIT) {
    throw new RangeError(`Hydra integer input '${name}' rounds outside |value| < 2^24`)
  }
  if (rounded === 0) rounded = 0
  if (unsigned) {
    if (rounded < 0) {
      throw new RangeError(`Hydra unsigned integer input '${name}' must be non-negative`)
    }
    return `${rounded >>> 0}u`
  }
  return String(rounded)
}

function hasLegacyShadersPragma(source, engine) {
  if (typeof engine?.extractShadersPragma === 'function') {
    return Boolean(engine.extractShadersPragma(source))
  }
  if (typeof source !== 'string') return false
  const lines = source.replace(/\/\*[\s\S]*?\*\//g, '').split(/\r?\n/)
  let sawSearch = false
  for (const rawLine of lines) {
    const line = rawLine.replace(/\/\/.*$/, '').trim()
    if (!line) continue
    if (!sawSearch) {
      if (/^search\b/.test(line)) { sawSearch = true; continue }
      return false
    }
    if (/^(?:seed|gamut|camera|migration)\b/.test(line)) continue
    if (/^shaders\s+1(?:\.(?:0|[1-9][0-9]*)){0,2};*$/.test(line)) return true
    return false
  }
  return false
}

function valueLiteral(value, input, temp, bindings, bindingTypes) {
  const type = input.type
  if (value && typeof value === 'object' &&
      (['Oscillator', 'Midi', 'Audio'].includes(value.type || value._ast?.type) ||
       isRuntimeIntegerFunction(value, input))) {
    // Dynamic uniform names must stay packable by the engine's WGSL byte
    // layout parser (parseWgslStructByteLayout): it treats Params members
    // whose name starts with `_` or `pad` (case-insensitive) as struct
    // padding and never packs them, so a `_`-prefixed dynamic uniform would
    // silently read 0 on the WebGPU backend (measured:
    // rotate_animated_uniform_parameter rendered without its animated angle,
    // maxDelta 230). `hydra_<temp>_<input>` keeps the temp-qualified
    // uniqueness of the per-chain uniform name without the leading
    // underscore; the same key is used in the GLSL declaration, the WGSL
    // Params member, and the pass uniform dict, so name-based packing
    // resolves it on every backend.
    const uniform = `hydra_${temp}_${input.name}`
    bindings[uniform] = {
      value,
      min: input.min ?? 0,
      max: input.max ?? 100,
      ...(type === 'int' ? { type: 'int' } : {})
    }
    bindingTypes[uniform] = type
    return uniform
  }
  const resolved = value && typeof value === 'object' && 'value' in value
    ? value.value
    : value

  if (type === 'int' || type === 'uint') {
    if (typeof resolved === 'boolean') return type === 'uint' ? (resolved ? '1u' : '0u') : (resolved ? '1' : '0')
    return coerceHydraIntLiteral(resolved, input)
  }
  if (typeof resolved === 'number' && Number.isFinite(resolved)) {
    const str = Object.is(resolved, -0) ? '-0.0' : String(resolved)
    const floatLiteral = (!str.includes('.') && !str.includes('e') && !str.includes('E'))
      ? `${str}.0`
      : str
    if (/^vec[234]$/.test(type)) {
      return `${type}(${floatLiteral})`
    }
    if (type === 'float' || !type) {
      return floatLiteral
    }
    return Number.isInteger(resolved) ? str : floatLiteral
  }
  if (typeof resolved === 'boolean') {
    if (/^vec[234]$/.test(type)) {
      return `${type}(${resolved ? '1.0' : '0.0'})`
    }
    if (type === 'float') return resolved ? '1.0' : '0.0'
    return resolved ? 'true' : 'false'
  }
  if (Array.isArray(resolved)) {
    if (!/^vec[234]$/.test(type)) throw new Error(`Unsupported Hydra input type '${type}'`)
    return `${type}(${resolved.map((item, index) => valueLiteral(
      item,
      { type: 'float', name: `${input.name}_${index}`, min: input.min, max: input.max },
      temp,
      bindings,
      bindingTypes
    )).join(', ')})`
  }
  throw new Error(`Unsupported dynamic Hydra input '${String(resolved)}'`)
}

function wrapperName(name) {
  return `_hydra_${name}`
}

function buildWrapper(effect) {
  const leading = LEADING_ARGUMENTS[effect.type]
  const inputs = (effect.inputs || []).filter((input, index) => (
    !isTextureInput(effect, input, index)
  ))
  const returnType = effect.type === 'coord' || effect.type === 'combineCoord'
    ? 'vec2'
    : 'vec4'
  const args = leading.concat(inputs)
    .map(input => `${input.type} ${input.name}`)
    .join(', ')

  return `${returnType} ${wrapperName(effect.name)}(${args}) {
${hydraGlslBody(effect)}
}`
}

function buildNode(step, effect, steps, bindings, bindingTypes) {
  const inputs = effect.inputs || []
  const values = inputs
    .filter((input, index) => !isTextureInput(effect, input, index))
    .map(input => valueLiteral(
      step.args?.[input.name] ?? input.default,
      input,
      step.temp,
      bindings,
      bindingTypes
    ))
  const suffix = values.length > 0 ? `, ${values.join(', ')}` : ''
  const upstream = step.from == null ? null : `_hydra_node_${step.from}`
  const textureInput = textureArgumentName(effect)
  let nested = null

  if (textureInput) {
    const reference = step.args?.[textureInput]
    if (reference?.kind !== 'temp' || !steps.has(reference.index)) {
      throw new Error(`Hydra effect '${effect.name}' requires a Hydra texture input`)
    }
    nested = `_hydra_node_${reference.index}`
  }

  let expression
  if (effect.type === 'src') {
    if (textureInput) throw new Error(`Hydra source '${effect.name}' cannot be fused`)
    expression = `${wrapperName(effect.name)}(_st${suffix})`
  } else if (!upstream) {
    throw new Error(`Hydra effect '${effect.name}' has no upstream source`)
  } else if (effect.type === 'coord') {
    expression = `${upstream}(${wrapperName(effect.name)}(_st${suffix}))`
  } else if (effect.type === 'color') {
    expression = `${wrapperName(effect.name)}(${upstream}(_st)${suffix})`
  } else if (effect.type === 'combine') {
    expression = `${wrapperName(effect.name)}(${upstream}(_st), ${nested}(_st)${suffix})`
  } else if (effect.type === 'combineCoord') {
    expression = `${upstream}(${wrapperName(effect.name)}(_st, ${nested}(_st)${suffix}))`
  } else {
    throw new Error(`Unsupported Hydra effect type '${effect.type}'`)
  }

  return `vec4 _hydra_node_${step.temp}(vec2 _st) {
  return ${expression};
}`
}

function usedUtilities(effects) {
  const bodies = effects.map(effect => effect.glsl).join('\n')
  return Object.entries(utilityGlsl)
    .filter(([name]) => new RegExp(`\\b${name}\\b\\s*\\(`).test(bodies))
    .map(([, utility]) => utility.glsl)
}

function reachableHydraSteps(finalTemp, steps) {
  const reachable = new Map()

  function visit(temp) {
    if (reachable.has(temp)) return
    const step = steps.get(temp)
    const name = step && effectName(step)
    const effect = name && EFFECTS.get(name)
    if (!step || !effect) throw new Error('Plan contains a non-Hydra node')
    reachable.set(temp, { step, effect })
    // A 2.x inline `src` starter replaces the chain image without consuming its
    // upstream predecessor, so stop walking `step.from` at `src` nodes.
    if (step.from != null && effect.type !== 'src') visit(step.from)
    const textureInput = textureArgumentName(effect)
    if (textureInput) {
      const reference = step.args?.[textureInput]
      if (reference?.kind !== 'temp') {
        throw new Error(`Hydra effect '${name}' uses an external texture`)
      }
      visit(reference.index)
    }
  }

  visit(finalTemp)
  return [...reachable.values()].sort((a, b) => a.step.temp - b.step.temp)
}

function buildShader(nodes, finalTemp) {
  const effects = [...new Map(nodes.map(({ effect }) => [effect.name, effect])).values()]
  const utilities = usedUtilities(effects)
  const wrappers = effects.map(buildWrapper)
  const steps = new Map(nodes.map(({ step }) => [step.temp, step]))
  const uniformBindings = {}
  const bindingTypes = {}
  const nodeFunctions = nodes.map(({ step, effect }) => buildNode(
    step,
    effect,
    steps,
    uniformBindings,
    bindingTypes
  ))
  const bindingDeclarations = Object.entries(bindingTypes)
    .map(([name, type]) => `uniform ${type} ${name};`)
    .join('\n')

  const glsl = `#version 300 es
precision highp float;
precision highp int;

uniform vec2 resolution;
uniform float time;
uniform sampler2D prevBuffer;
${bindingDeclarations}

out vec4 fragColor;

${utilities.join('\n\n')}

${wrappers.join('\n\n')}

${nodeFunctions.join('\n\n')}

void main() {
  vec2 _st = vec2(gl_FragCoord.x, resolution.y - gl_FragCoord.y) / resolution.xy;
  fragColor = _hydra_node_${finalTemp}(_st);
}
`
  return { glsl, uniformBindings, bindingTypes }
}

/*
 * The engine scopes an element's declared node-local texture specs to its
 * `id_<id>@<op>` state key, while a render pass's main 2D output keeps the
 * position-keyed `node_<temp>_out` name. Without an `_id:` the two names
 * coincide, so a declared output spec (the port's rgba32f Hydra staging)
 * reaches the texture the pass actually writes. With an `_id:` the spec
 * lands on the element-keyed texture, the pass output falls back to the
 * engine-default rgba16f, and the extra fp16 quantization shifts bytes that
 * sit on an 8-bit rounding boundary away from the legacy Hydra comparison.
 * Mirror the element-keyed spec back onto the pass output texture and
 * recreate the backend texture, so a Hydra element stages its declared
 * output precision whether or not it carries an `_id:`.
 */
export function reconcileElementOutputFormats(pipeline) {
  const textures = pipeline?.graph?.textures
  const passes = pipeline?.graph?.passes
  const backend = pipeline?.backend
  if (!(textures instanceof Map) || !Array.isArray(passes) || !backend?.textures) return
  for (const pass of passes) {
    if (!pass?.stateId || !pass.nodeId) continue
    const elementSpec = textures.get(`${pass.stateId}_out`)
    const format = elementSpec?.format
    if (!format) continue
    for (const texId of Object.values(pass.outputs || {})) {
      if (texId !== `${pass.nodeId}_out`) continue
      const existing = backend.textures.get(texId)
      textures.set(texId, { ...elementSpec })
      if (!existing || existing.format === format) continue
      pipeline.recreateTexturePreserving(texId, {
        ...elementSpec,
        width: existing.width,
        height: existing.height
      })
    }
  }
}

export function buildHydraShaderOverrides(compiled, promotedSurfaces = null) {
  const shaderOverrides = {}
  const outputSurfaces = []
  const preserveSurfaces = []
  const retainSurfaces = []
  const uniformBindings = {}
  const effectivePromoted = new Set(
    promotedSurfaces instanceof Map ? promotedSurfaces.keys() : (promotedSurfaces || [])
  )

  for (const plan of compiled?.plans || []) {
    const chain = plan.chain || []
    const writeStep = [...chain].reverse().find(step => step.op === '_write')
    const finalTemp = writeStep?.from
    const output = plan.write?.name || writeStep?.args?.tex?.name

    for (const step of chain) {
      if (step.op === '_write') continue
      for (const value of Object.values(step.args || {})) {
        if (value?.kind === 'output') retainSurfaces.push(value.name)
      }
      if (output && effectName(step) === 'prev') {
        preserveSurfaces.push(output)
        retainSurfaces.push(output)
      }
    }

    if (finalTemp == null || !output) continue

    const steps = new Map(
      chain
        .filter(step => !step.builtin)
        .map(step => [step.temp, step])
    )
    const finalStep = steps.get(finalTemp)
    if (finalStep && effectName(finalStep)) {
      outputSurfaces.push(output)
      effectivePromoted.add(output)
      for (const step of steps.values()) {
        const name = effectName(step)
        if (!name) continue
        for (const value of Object.values(step.args || {})) {
          if (value?.kind === 'output') {
            if (value.name === output) preserveSurfaces.push(output)
          }
        }
      }
    } else if (output) {
      // Downstream-format parity: a plan whose final node is native (engine
      // or builtin) but whose inputs read a Hydra-promoted surface must not
      // have its write target fall back to the engine-default rgba16f — the
      // fp16 write quantization would corrupt Hydra-produced values before
      // the 8-bit readback (the hydra_to_native_read_surface residual).
      // Promote the write target and preserve its contents across the
      // format migration.
      const readsPromotedSurface = (plan.chain || []).some(step =>
        step.op !== '_write' &&
        Object.values(step.args || {}).some(value =>
          value?.kind === 'output' && effectivePromoted.has(value.name)))
      if (readsPromotedSurface) {
        if (!outputSurfaces.includes(output)) {
          outputSurfaces.push(output)
          preserveSurfaces.push(output)
        }
        effectivePromoted.add(output)
      } else {
        effectivePromoted.delete(output)
      }
    }

    try {
      const nodes = reachableHydraSteps(finalTemp, steps)
      const final = nodes.find(({ step }) => step.temp === finalTemp)
      const fused = buildShader(nodes, finalTemp)
      const override = { glsl: fused.glsl }
      // WebGPU source: translate the fused program. The program's
      // texture bindings mirror the target effect definition's pass inputs;
      // the only dynamic uniforms are the injected oscillator uniforms.
      try {
        // The texture bindings must mirror the target effect definition's
        // pass inputs exactly (inputTex, tex/tex2 from the leading _c0/_c1
        // classification for combine/combineCoord finals, prevBuffer) — the
        // engine's bind group declares every pass-input pair.
        override.wgsl = translateFusedProgram(fused.glsl, {
          textureInputs: hydraPassTextureInputs(final.effect),
          uniformNames: Object.keys(fused.uniformBindings),
          uniformTypes: fused.bindingTypes
        })
      } catch (_) {
        // A translation failure leaves the GLSL override untouched; the
        // WebGPU backend will report the missing WGSL source for this
        // program, which is the truthful observable state.
      }
      shaderOverrides[finalTemp] = {
        [final.effect.name]: override
      }
      if (Object.keys(fused.uniformBindings).length > 0) {
        uniformBindings[finalTemp] = fused.uniformBindings
      }
    } catch (_) {}
  }

  const result = {
    shaderOverrides,
    outputSurfaces: [...new Set(outputSurfaces)]
  }
  if (preserveSurfaces.length > 0) {
    result.preserveSurfaces = [...new Set(preserveSurfaces)]
  }
  if (retainSurfaces.length > 0) {
    result.retainSurfaces = [...new Set(retainSurfaces)]
  }
  if (Object.keys(uniformBindings).length > 0) result.uniformBindings = uniformBindings
  return result
}

function mergeShaderOverrides(generated, supplied = {}) {
  const merged = {}
  for (const [temp, programs] of Object.entries(generated)) {
    merged[temp] = { ...programs }
  }
  for (const [temp, programs] of Object.entries(supplied)) {
    merged[temp] = { ...(merged[temp] || {}), ...programs }
  }
  return merged
}

function destroyBackups(backend, backups) {
  for (const backup of backups) {
    try {
      backend?.destroyTexture?.(backup.name)
    } catch (_) {}
  }
}

function backupSurfaceRead(pipeline, surface) {
  const { backend } = pipeline
  const state = pipeline.surfaces.get(surface)
  const texture = state && backend.textures.get(state.read)
  if (!state || !texture || typeof backend.createTexture !== 'function' ||
      typeof backend.copyTexture !== 'function') {
    throw new Error(`Cannot preserve Hydra surface '${surface}' during format migration`)
  }

  const name = `_hydra_surface_backup_${surface}_${surfaceBackupIndex++}`
  backend.createTexture(name, {
    width: texture.width,
    height: texture.height,
    format: texture.format,
    usage: ['render', 'sample', 'copySrc', 'copyDst']
  })
  try {
    backend.copyTexture(state.read, name)
  } catch (error) {
    try {
      backend.destroyTexture?.(name)
    } catch (_) {}
    throw error
  }
  return { name, surface }
}

function reconcileSurfaceFormats(
  renderer,
  outputSurfaces,
  preserveSurfaces = [],
  retainSurfaces = [],
  preBackups = []
) {
  const pipeline = renderer.pipeline
  if (!pipeline?.graph?.textures || !pipeline.backend?.textures || !pipeline.surfaces) {
    destroyBackups(pipeline?.backend, preBackups)
    return
  }

  const promoted = new Set(outputSurfaces)
  const preserve = new Set(preserveSurfaces)
  const retain = new Set(retainSurfaces)
  const previous = PROMOTED_SURFACES.get(renderer) || new Map()
  const current = new Map()
  const touched = new Set([...previous.keys(), ...promoted])

  for (const surface of promoted) {
    const existing = pipeline.graph.textures.get(`global_${surface}`)
    const hasPolicy = existing?.mipmaps !== undefined || existing?.persistent !== undefined
    const spec = hasPolicy
      ? {
          ...HYDRA_SURFACE_SPEC,
          ...(existing.mipmaps !== undefined ? { mipmaps: existing.mipmaps } : {}),
          ...(existing.persistent !== undefined ? { persistent: existing.persistent } : {})
        }
      : HYDRA_SURFACE_SPEC
    pipeline.graph.textures.set(`global_${surface}`, spec)
    current.set(surface, spec)
  }
  for (const surface of retain) {
    if (current.has(surface) || !previous.has(surface)) continue
    const spec = previous.get(surface)
    pipeline.graph.textures.set(`global_${surface}`, spec)
    current.set(surface, spec)
  }
  for (const [surface, spec] of previous) {
    const key = `global_${surface}`
    if (!current.has(surface) && pipeline.graph.textures.get(key) === spec) {
      pipeline.graph.textures.delete(key)
    }
  }

  const backups = [...preBackups]
  const surfacesToMigrate = []
  try {
    for (const surface of touched) {
      const state = pipeline.surfaces.get(surface)
      if (!state) continue
      const key = `global_${surface}`
      const desired = pipeline.graph.textures.get(key)?.format || 'rgba16f'
      const actual = pipeline.backend.textures.get(state.read)?.format
      if (actual === desired) continue
      if (preserve.has(surface) && pipeline.backend.getName?.() === 'WebGPU') {
        const base = current.get(surface) || HYDRA_SURFACE_SPEC
        const retained = { ...base, format: actual }
        pipeline.graph.textures.set(key, retained)
        current.set(surface, retained)
        continue
      }
      if (preserve.has(surface) && !backups.some(b => b.surface === surface)) {
        backups.push(backupSurfaceRead(pipeline, surface))
      }
      surfacesToMigrate.push({ surface, state })
    }
  } catch (error) {
    destroyBackups(pipeline.backend, backups)
    throw error
  }

  let recreate = false
  for (const { surface, state } of surfacesToMigrate) {
    try { pipeline.backend.destroyTexture(state.read) } catch (_) {}
    try { pipeline.backend.destroyTexture(state.write) } catch (_) {}
    pipeline.surfaces.delete(surface)
    recreate = true
  }
  if (recreate) {
    try {
      pipeline.createSurfaces()
      for (const backup of backups) {
        const state = pipeline.surfaces.get(backup.surface)
        if (!state) throw new Error(`Hydra surface '${backup.surface}' was not recreated`)
        pipeline.backend.copyTexture(backup.name, state.read)
      }
    } finally {
      destroyBackups(pipeline.backend, backups)
    }
  } else if (backups.length > 0) {
    try {
      for (const backup of backups) {
        const state = pipeline.surfaces.get(backup.surface)
        if (state) {
          pipeline.backend.copyTexture(backup.name, state.read)
        }
      }
    } finally {
      destroyBackups(pipeline.backend, backups)
    }
  }
  PROMOTED_SURFACES.set(renderer, current)
}

function applyUniformBindings(pipeline, uniformBindings = {}) {
  for (const [temp, bindings] of Object.entries(uniformBindings)) {
    const passes = (pipeline?.graph?.passes || [])
      .filter(pass => pass.nodeId === `node_${temp}`)
    for (const pass of passes) {
      pass.uniforms ||= {}
      pass.uniformSpecs ||= {}
      for (const [name, binding] of Object.entries(bindings)) {
        pass.uniforms[name] = binding.value
        pass.uniformSpecs[name] = {
          min: binding.min,
          max: binding.max,
          ...(binding.type ? { type: binding.type } : {})
        }
      }
    }
  }
}

export function installHydraCompiler(engine) {
  const prototype = engine?.CanvasRenderer?.prototype
  if (!prototype || typeof prototype.compile !== 'function' || typeof engine.compile !== 'function') {
    throw new Error('Noisemaker CanvasRenderer compiler is required')
  }
  if (prototype[INSTALLED]) return engine

  const compile = prototype.compile
  Object.defineProperty(prototype, INSTALLED, { value: true })
  async function runCompileWithHydraParity(source, options = {}) {
    // Programs carrying a `shaders 1*` pragma compile inside the engine's
    // isolated 1.x edition store; never run them through 2.x global compile.
    if (hasLegacyShadersPragma(source, engine)) {
      return compile.call(this, source, options)
    }
    const compiled = engine.compile(source, options)
    const previous = PROMOTED_SURFACES.get(this) || new Map()
    const hydra = buildHydraShaderOverrides(compiled, previous)
    const promoted = new Set(hydra.outputSurfaces)
    const retain = new Set(hydra.retainSurfaces)
    const preserve = new Set(hydra.preserveSurfaces)
    const current = new Map()

    const existingPipeline = this.pipeline
    const isWebGPU = existingPipeline?.backend?.getName?.() === 'WebGPU'

    for (const surface of promoted) {
      const existingSpec = existingPipeline?.graph?.textures?.get?.(`global_${surface}`)
      const hasPolicy = existingSpec?.mipmaps !== undefined || existingSpec?.persistent !== undefined
      const baseSpec = hasPolicy
        ? {
            ...HYDRA_SURFACE_SPEC,
            ...(existingSpec.mipmaps !== undefined ? { mipmaps: existingSpec.mipmaps } : {}),
            ...(existingSpec.persistent !== undefined ? { persistent: existingSpec.persistent } : {})
          }
        : HYDRA_SURFACE_SPEC

      if (isWebGPU && preserve.has(surface)) {
        const state = existingPipeline?.surfaces?.get(surface)
        const actual = state && existingPipeline?.backend?.textures?.get(state.read)?.format
        if (actual && actual !== baseSpec.format) {
          current.set(surface, { ...baseSpec, format: actual })
          continue
        }
      }
      current.set(surface, baseSpec)
    }
    for (const surface of retain) {
      if (current.has(surface) || !previous.has(surface)) continue
      current.set(surface, previous.get(surface))
    }

    const backups = []
    let restoreCreateSurfaces = null
    if (existingPipeline) {
      if (existingPipeline.surfaces && existingPipeline.backend?.textures) {
        try {
          for (const surface of existingPipeline.surfaces.keys()) {
            const state = existingPipeline.surfaces.get(surface)
            if (!state) continue
            const actual = existingPipeline.backend.textures.get(state.read)?.format
            const desired = current.get(surface)?.format || 'rgba16f'
            if (actual && actual !== desired && preserve.has(surface)) {
              backups.push(backupSurfaceRead(existingPipeline, surface))
            }
          }
        } catch (error) {
          destroyBackups(existingPipeline.backend, backups)
          throw error
        }
      }

      if (typeof existingPipeline.createSurfaces === 'function') {
        let wrapperState = CREATE_SURFACES_WRAPPERS.get(existingPipeline)
        if (!wrapperState) {
          const origCreateSurfaces = existingPipeline.createSurfaces
          const hadOwnProperty = Object.prototype.hasOwnProperty.call(existingPipeline, 'createSurfaces')
          const activeSpecs = []
          const createSurfacesWithHydraParity = function() {
            if (this.graph?.textures && activeSpecs.length > 0) {
              const latest = activeSpecs[activeSpecs.length - 1]
              for (const [surface, spec] of latest) {
                this.graph.textures.set(`global_${surface}`, spec)
              }
            }
            return origCreateSurfaces.call(this)
          }
          wrapperState = {
            origCreateSurfaces,
            hadOwnProperty,
            wrapper: createSurfacesWithHydraParity,
            activeSpecs
          }
          CREATE_SURFACES_WRAPPERS.set(existingPipeline, wrapperState)
          existingPipeline.createSurfaces = createSurfacesWithHydraParity
        }
        wrapperState.activeSpecs.push(current)
        let restored = false
        restoreCreateSurfaces = () => {
          if (restored) return
          restored = true
          const idx = wrapperState.activeSpecs.lastIndexOf(current)
          if (idx >= 0) wrapperState.activeSpecs.splice(idx, 1)
          if (wrapperState.activeSpecs.length === 0) {
            CREATE_SURFACES_WRAPPERS.delete(existingPipeline)
            if (existingPipeline.createSurfaces === wrapperState.wrapper) {
              if (wrapperState.hadOwnProperty) {
                existingPipeline.createSurfaces = wrapperState.origCreateSurfaces
              } else {
                delete existingPipeline.createSurfaces
              }
            }
          }
        }
      }
    }

    let pipeline
    let succeeded = false
    try {
      pipeline = await compile.call(this, source, {
        ...options,
        shaderOverrides: mergeShaderOverrides(
          hydra.shaderOverrides,
          options.shaderOverrides
        )
      })
      succeeded = true
    } finally {
      if (restoreCreateSurfaces) restoreCreateSurfaces()
      if (!succeeded) {
        destroyBackups(existingPipeline?.backend, backups)
      }
    }

    if (!pipeline || this.pipeline !== pipeline) {
      destroyBackups(existingPipeline?.backend, backups)
      return pipeline
    }

    reconcileElementOutputFormats(pipeline)

    if (existingPipeline && existingPipeline !== pipeline) {
      destroyBackups(existingPipeline?.backend, backups)
      backups.length = 0
    }

    applyUniformBindings(pipeline, hydra.uniformBindings)
    reconcileSurfaceFormats(
      this,
      hydra.outputSurfaces,
      hydra.preserveSurfaces,
      hydra.retainSurfaces,
      backups
    )
    return pipeline
  }

  prototype.compile = function compileWithHydraParity(source, options = {}) {
    const run = () => runCompileWithHydraParity.call(this, source, options)
    const previousQueue = COMPILE_QUEUES.get(this)
    const pending = previousQueue ? previousQueue.then(run, run) : run()
    const tail = pending.then(() => {}, () => {})
    COMPILE_QUEUES.set(this, tail)
    tail.then(() => {
      if (COMPILE_QUEUES.get(this) === tail) COMPILE_QUEUES.delete(this)
    })
    return pending
  }

  return engine
}

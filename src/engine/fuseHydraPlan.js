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

// A value the port cannot literalize into the generated program. Tagged so
// the fused-override builder reports it instead of falling back to the
// per-effect path with a uniform the engine cannot pack (which renders wrong
// pixels without any error).
function unsupportedInput(input, effectName, value) {
  const error = new Error(
    `Hydra input '${input.name}' of effect '${effectName}' expects a number, a boolean or an array of numbers; got ${JSON.stringify(value)}`
  )
  error.hydraInputError = true
  return error
}

// Animated parameter sources bind to a per-chain uniform instead of a
// literal, so they are valid wherever a number is valid, including as one
// component of a vector input.
function unwrapValue(value) {
  return value && typeof value === 'object' && 'value' in value
    ? value.value
    : value
}

function isDynamicInput(value) {
  return Boolean(value && typeof value === 'object' &&
    ['Oscillator', 'Midi', 'Audio'].includes(value.type || value._ast?.type))
}

function valueLiteral(value, input, temp, bindings, bindingTypes, effectName) {
  const type = input.type
  if (isDynamicInput(value)) {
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
      max: input.max ?? 100
    }
    bindingTypes[uniform] = type
    return uniform
  }
  const resolved = unwrapValue(value)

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
    const width = /^vec([234])$/.exec(type)
    if (!width) throw unsupportedInput(input, effectName, resolved)
    // A vecN input is inlined as a constructor, so its array must carry
    // exactly N scalars: a short array builds `vec4(a, b, c)`, which the
    // shader compiler rejects at render time with a message that names
    // neither the effect nor the input argument.
    if (resolved.length !== Number(width[1])) {
      const error = new Error(
        `Hydra input '${input.name}' of effect '${effectName}' expects ${width[1]} components; got ${resolved.length}`
      )
      error.hydraInputError = true
      throw error
    }
    // Every component must be a finite number or an animated parameter: a
    // nested array or a string would be inlined as an unrelated identifier,
    // and the fused program would silently fall back to the per-effect path
    // with a uniform the engine cannot pack.
    resolved.forEach((item, index) => {
      if (isDynamicInput(item)) return
      const component = unwrapValue(item)
      if (typeof component !== 'number' || !Number.isFinite(component)) {
        const error = new Error(
          `Hydra input '${input.name}' of effect '${effectName}' expects a finite number at component ${index}; got ${JSON.stringify(item)}`
        )
        error.hydraInputError = true
        throw error
      }
    })
    return `${type}(${resolved.map((item, index) => valueLiteral(
      item,
      { type: 'float', name: `${input.name}_${index}`, min: input.min, max: input.max },
      temp,
      bindings,
      bindingTypes,
      effectName
    )).join(', ')})`
  }
  if (typeof resolved === 'number') {
    // A non-finite number cannot become a shader literal.
    const error = new Error(
      `Hydra input '${input.name}' of effect '${effectName}' expects a finite number; got ${String(resolved)}`
    )
    error.hydraInputError = true
    throw error
  }
  throw unsupportedInput(input, effectName, resolved)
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
      bindingTypes,
      effect.name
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
    if (step.from != null) visit(step.from)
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

export function buildHydraShaderOverrides(compiled, promotedSurfaces = null) {
  const shaderOverrides = {}
  const outputSurfaces = []
  const preserveSurfaces = []
  const retainSurfaces = []
  const uniformBindings = {}
  const effectivePromoted = new Set(
    promotedSurfaces instanceof Map ? promotedSurfaces.keys() : (promotedSurfaces || [])
  )
  const demotedSurfaces = new Set()

  for (const plan of compiled?.plans || []) {
    const chain = plan.chain || []
    const writeStep = [...chain].reverse().find(step => step.op === '_write')
    const finalTemp = writeStep?.from
    const output = plan.write?.name || writeStep?.args?.tex?.name

    // Every non-write step that references an output surface reads that
    // surface's prior contents, whether the step is a Hydra effect, a
    // builtin `_read`, or a native step the fusion declines. `hydra.prev`
    // carries no arguments and reads the chain's own output surface
    // implicitly.
    const readSurfaces = new Set()
    for (const step of chain) {
      if (step.op === '_write') continue
      for (const value of Object.values(step.args || {})) {
        if (value?.kind !== 'output') continue
        readSurfaces.add(value.name)
        if (!demotedSurfaces.has(value.name)) retainSurfaces.push(value.name)
      }
      if (output && effectName(step) === 'prev') {
        readSurfaces.add(output)
        if (!demotedSurfaces.has(output)) retainSurfaces.push(output)
      }
    }

    // Preserve a write target only when this plan reads its prior contents.
    // Preserving an unread target pins its pre-existing format on WebGPU and
    // blocks the rgba8 promotion of a downstream native output.
    if (output && readSurfaces.has(output)) preserveSurfaces.push(output)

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
      demotedSurfaces.delete(output)
    } else if (output) {
      // Downstream-format parity: a plan whose final node is native (engine
      // or builtin) but whose inputs read a Hydra-promoted surface must not
      // have its write target fall back to the engine-default rgba16f — the
      // fp16 write quantization would corrupt Hydra-produced values before
      // the 8-bit readback (the hydra_to_native_read_surface residual).
      // Promote the write target; preservation is decided above from the
      // surfaces this plan actually reads.
      const readsPromotedSurface = [...readSurfaces].some(name => effectivePromoted.has(name))
      if (readsPromotedSurface) {
        if (!outputSurfaces.includes(output)) outputSurfaces.push(output)
        effectivePromoted.add(output)
        demotedSurfaces.delete(output)
      } else {
        effectivePromoted.delete(output)
        demotedSurfaces.add(output)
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
    } catch (error) {
      // A malformed input value is the caller's error, not a plan shape the
      // fusion can decline: rethrow it so compile() reports the effect and
      // argument instead of an opaque shader-compiler failure at render time.
      // Plan shapes that cannot be fused (non-Hydra steps, external textures)
      // still fall back to the registered per-effect programs.
      if (error?.hydraInputError) throw error
    }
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
          max: binding.max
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

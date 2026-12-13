export const DEFAULT_CDN = 'https://shaders.noisedeck.app/2.0.0-pre.23'

let _engineModule = null
let _engineCDN = null
let _enginePromise = null

function cdnMismatchError(activeCdn, requestedCdn) {
  return new Error(
    `loadEngine: already loaded from ${activeCdn}; cannot reload from ${requestedCdn}. ` +
    'The engine is a singleton; use a fresh page to switch.'
  )
}

export async function loadEngine(cdn = DEFAULT_CDN) {
  if (_engineModule) {
    if (_engineCDN !== cdn) {
      throw cdnMismatchError(_engineCDN, cdn)
    }
    return _engineModule
  }
  if (_enginePromise) {
    if (_engineCDN !== cdn) {
      throw cdnMismatchError(_engineCDN, cdn)
    }
    return _enginePromise
  }

  const url = `${cdn}/noisemaker-shaders-core.esm.min.js`
  _engineCDN = cdn
  _enginePromise = import(url).then(mod => {
    _engineModule = mod
    return mod
  }).catch(err => {
    _enginePromise = null
    _engineCDN = null
    throw new Error(`Failed to load Noisemaker engine from ${url}: ${err.message}`)
  })
  return _enginePromise
}

export function getEngine() {
  if (!_engineModule) {
    throw new Error('Engine not loaded — await loadEngine() first.')
  }
  return _engineModule
}

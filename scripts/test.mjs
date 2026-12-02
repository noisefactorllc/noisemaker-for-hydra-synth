#!/usr/bin/env node
/*
 * Single-command CI: spawn http-server, run exact browser pixel parity in
 * headless Chrome, parse pass/fail counts, and exit non-zero on failure.
 *
 * Designed to find an executable Chrome/Chromium via the CHROME env var or a
 * list of common install paths (macOS, Linux, snap). The selected binary is
 * reported in the output so parity evidence records its provenance.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { Buffer } from 'node:buffer'
import { cleanupScratchBundle, LEGACY_BUNDLE, materializeLegacyBundle } from './upstream-bundle.mjs'
import { evaluateSweep, parseSummary, TOTAL_CASES } from './ci-gate.mjs'
import { deriveSweepCaseIds } from './sweep-case-set.mjs'
import { accessSync, constants, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const CHROME_CANDIDATES = process.env.CHROME ? [process.env.CHROME] : [
  process.env.CHROME_BIN,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/snap/bin/chromium'
].filter(Boolean)

const SWEEPS = [
  { url: '/dev-noisemaker/pixel-parity.html', name: 'pixel-parity-64x64', expectPass: TOTAL_CASES },
  { url: '/dev-noisemaker/pixel-parity.html?w=96&h=48', name: 'pixel-parity-96x48', expectPass: TOTAL_CASES }
]

export function evaluateTestSweep(domText, totalCases = TOTAL_CASES, expectedIds = deriveSweepCaseIds()) {
  const summary = parseSummary(domText)
  const { passed, reasons } = evaluateSweep(summary, totalCases, expectedIds)
  return { summary, passed, reasons }
}

function resolveChrome() {
  const chrome = CHROME_CANDIDATES.find(p => {
    try {
      if (statSync(p).isFile() && accessSync(p, constants.X_OK) === undefined) return true
      console.error(`[test] Chrome candidate not an executable file: ${p}`)
      return false
    } catch (_e) { return false }
  })
  if (!chrome) {
    if (process.env.CHROME) {
      console.error(`[test] CHROME is set but not an executable file: ${process.env.CHROME}. Refusing to fall through to another candidate.`)
    } else {
      console.error(`No executable Chrome found. Tried: ${CHROME_CANDIDATES.join(', ')}. Set CHROME=<path>.`)
    }
    process.exit(1)
  }
  console.log(`[test] using Chrome binary: ${chrome}`)
  return chrome
}

function pickFreePort() {
  const allowed = (process.env.HOST_PORTS || '').split(',').map(Number).filter(n => Number.isInteger(n) && n > 0).concat(0)
  return new Promise((resolve, reject) => {
    const attempt = i => {
      const srv = createServer()
      srv.unref()
      srv.on('error', () => {
        if (i + 1 < allowed.length) attempt(i + 1)
        else reject(new Error('no bindable port (tried ' + allowed.join(',') + ')'))
      })
      srv.listen(allowed[i], '127.0.0.1', () => {
        const { port } = srv.address()
        srv.close(() => resolve(port))
      })
    }
    attempt(0)
  })
}

function startServer(port) {
  // Installs use --bin-links=false, so no http-server binary exists; run it
  // through node directly from the installed dependency.
  const proc = spawn(process.execPath,
    [join(process.cwd(), 'node_modules', 'http-server', 'bin', 'http-server'),
      '-p', String(port), '-s'],
    { stdio: ['ignore', 'pipe', 'pipe'] })
  return proc
}

async function waitForServer(port, timeoutMs = 5000) {
  // The served page must byte-match the checkout's sweep page, so a foreign
  // server that happens to bind the chosen port cannot pass this probe
  // (same identity check as scripts/ci-gate.mjs).
  const localPage = readFileSync(join(process.cwd(), 'dev-noisemaker', 'pixel-parity.html'))
  const t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(`http://localhost:${port}/dev-noisemaker/pixel-parity.html`)
      if (r.ok) {
        const body = Buffer.from(await r.arrayBuffer())
        if (!body.equals(localPage)) {
          throw new Error(`port ${port} is serving foreign content — refusing to run the sweep against it`)
        }
        return
      }
    } catch (e) {
      if (e instanceof Error && e.message.includes('foreign content')) throw e
    }
    await new Promise(r => setTimeout(r, 200))
  }
  throw new Error(`Server didn't come up on port ${port}`)
}

function runChromeDump(chrome, port, url) {
  // Per-dump standalone child (scripts/chrome-dump.mjs), the same entrypoint
  // the strict gate uses: fresh profile dir per dump, mock keychain on macOS,
  // CDN-through-proxy with loopback bypass, and a DOM-complete acceptance — on macOS hosts
  // full-browser builds print the complete DOM (sweep summary included) and
  // then never exit, so the dump is accepted on the summary marker instead of
  // the process exit (see scripts/chrome-dump.mjs). One launch retry: a slow
  // host can legitimately exceed one dump window; the retry is a launch
  // retry, never a parity retry — a real mismatch still fails. Dump window
  // is env-tunable (HOST-DELEGATED runs use a larger window within the
  // GPU host's cap).
  const scratchRoot = process.env.HOST_SCRATCH || tmpdir()
  mkdirSync(scratchRoot, { recursive: true })
  const tmp = mkdtempSync(join(scratchRoot, 'hydra-test-'))
  const out = join(tmp, 'dom.html')
  const dumpTimeout = Number(process.env.HYDRA_TEST_DUMP_TIMEOUT) || 900000
  const childArgs = [join(process.cwd(), 'scripts', 'chrome-dump.mjs'), chrome,
    `http://localhost:${port}${url}`, String(dumpTimeout), out,
    process.env.HYDRA_TEST_CHROME_ARGS || '']
  const childOpts = { encoding: 'utf8', timeout: dumpTimeout + 120000, killSignal: 'SIGKILL' }
  try {
    let result = spawnSync(process.execPath, childArgs, childOpts)
    const childFailed = r => r.status !== 0 || (r.stderr || '').toString().trim() !== '' || r.error
    if (childFailed(result)) {
      console.log('[test] chrome dump timed out or crashed; retrying once (launch retry)')
      result = spawnSync(process.execPath, childArgs, childOpts)
    }
    if (childFailed(result)) {
      throw new Error(`chrome dump failed (exit=${result.status}): ${((result.stderr || '') || (result.error && result.error.message) || '').toString().trim().slice(0, 300)}`)
    }
    const dom = readFileSync(out, 'utf8')
    if (!dom) throw new Error('chrome exited with no DOM output (timeout or crash)')
    return dom
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

async function main() {
  const chrome = resolveChrome()
  // A sandboxed host may only serve on an allow-listed loopback range; the
  // first bindable entry of HOST_PORTS wins; the ephemeral port (0) is the
  // final fallback. Same policy as scripts/ci-gate.mjs. An explicit PORT env
  // still pins the server port.
  const port = process.env.PORT ? Number(process.env.PORT) : await pickFreePort()
  const expectedIds = deriveSweepCaseIds()
  if (expectedIds.length !== TOTAL_CASES) {
    throw new Error(`derived expected case-id set has ${expectedIds.length} ids != TOTAL_CASES ${TOTAL_CASES}`)
  }

  let server, exitCode = 0
  // The retained upstream Hydra comparison bundle is materialized by the
  // shared pinned helper (scripts/upstream-bundle.mjs): identical bytes and
  // SHA-256 pin as the strict gate, bootstrapping the remote on a bare
  // checkout.
  let addedUpstream = false
  try {
    addedUpstream = materializeLegacyBundle('[test]').addedUpstream
    console.log(`[test] starting http-server on port ${port}`)
    server = startServer(port)
    await waitForServer(port)

    for (const { url, name, expectPass } of SWEEPS) {
      console.log(`\n[test] ${name}: GET ${url}`)
      const dom = runChromeDump(chrome, port, url)
      const { summary, passed, reasons } = evaluateTestSweep(dom, expectPass, expectedIds)
      const { ok, fail, total, failures, perCaseCount } = summary
      console.log(`[test] ${name}: ${ok ?? 0} ok, ${fail ?? 0} fail / ${total ?? 0} total (${perCaseCount} per-case lines, expected ${expectPass})`)
      if (failures.length > 0) {
        console.log('[test] failures:')
        for (const f of failures.slice(0, 10)) console.log(`         ${f}`)
      }
      if (!passed) {
        for (const reason of reasons) console.log(`[test] FAIL: ${reason}`)
        exitCode = 1
      }
    }

    console.log(exitCode === 0
      ? '\n[test] ALL GREEN'
      : '\n[test] FAILURES — see above')
  } catch (err) {
    console.error('[test] error:', err)
    exitCode = 2
  } finally {
    if (server) server.kill('SIGTERM')
    rmSync(LEGACY_BUNDLE, { force: true })
    if (addedUpstream) spawnSync('git', ['remote', 'remove', 'upstream'], { encoding: 'utf8' })
  }
  process.exit(exitCode)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}

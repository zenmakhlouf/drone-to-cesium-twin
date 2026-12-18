import * as Cesium from 'cesium'

export const variants = ['original', 'A', 'B', 'C'] as const
type Variant = typeof variants[number]
type Index = { build: string, bytes: Record<Variant, number>, settings: { caps: Record<string, number[]> } }
const overviewMs = 3_000
const routeMs = 20_000
const MiB = 1024 ** 2
const options = { maximumScreenSpaceError: 16, cacheBytes: 512 * MiB, maximumCacheOverflowBytes: 512 * MiB }
const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))

export function tileUrl(name: Variant) {
  return name === 'original' ? '/tiles/model/tileset.json' : `/tiles/bench/${name}/tileset.json`
}

// t is elapsed wall time as a fraction of a pass. Hold the close view for 20% of the pass.
export function setPose(viewer: Cesium.Viewer, tiles: Cesium.Cesium3DTileset, t: number) {
  const f = Math.min(1, t / .4, (1 - t) / .4)
  const near = f * f * (3 - 2 * f)
  const heading = Cesium.Math.toRadians(30 + 120 * t)
  const pitch = Cesium.Math.toRadians(-75 + 35 * near)
  viewer.camera.lookAt(tiles.boundingSphere.center, new Cesium.HeadingPitchRange(heading, pitch, 850 - 790 * near))
}

function frameStats(times: number[]) {
  const fps = (values: number[]) => 1000 * values.length / values.reduce((a, b) => a + b, 0)
  const slow = [...times].sort((a, b) => b - a).slice(0, Math.ceil(times.length / 100))
  return { fps: fps(times), low1: fps(slow) }
}

async function measure(viewer: Cesium.Viewer, name: Variant, update: (s: string) => void, signal: AbortSignal) {
  update(`${name} · Loading overview`)
  const started = performance.now()
  const tiles = await Cesium.Cesium3DTileset.fromUrl(tileUrl(name), options)
  const scene = viewer.scene
  scene.primitives.add(tiles)
  let failure = ''
  let visible = 0
  let finest = 0
  let peakBytes = 0
  let maxSSE = options.maximumScreenSpaceError
  tiles.tileFailed.addEventListener((e: { url: string, message: string }) => {
    failure = `${e.url} · ${e.message}`
  })
  tiles.tileVisible.addEventListener((tile: Cesium.Cesium3DTile) => {
    visible++
    if (tile.content.url?.includes('LOD-0/')) finest++
  })
  function render(t: number) {
    signal.throwIfAborted()
    visible = finest = 0
    setPose(viewer, tiles, t)
    viewer.render()
    if (failure) throw Error(failure)
    peakBytes = Math.max(peakBytes, tiles.totalMemoryUsageInBytes)
    // This runtime property is missing from Cesium 1.147's TypeScript declarations.
    const adjusted = (tiles as Cesium.Cesium3DTileset & { memoryAdjustedScreenSpaceError?: number }).memoryAdjustedScreenSpaceError
    maxSSE = Math.max(maxSSE, adjusted ?? options.maximumScreenSpaceError)
    return visible > 0 && tiles.tilesLoaded
  }
  try {
    // Exclude startup from the flight. A blank frame can report tilesLoaded.
    let settled = 0
    while (settled < 5) {
      await nextFrame()
      settled = render(0) ? settled + 1 : 0
      if (performance.now() - started > 90_000) throw Error('Overview did not settle within 90 s')
    }
    const settledAt = performance.now()
    const loadMs = settledAt - started
    const overviewTiles = visible
    const overviewFramesMs: number[] = []
    update(`${name} · Measuring full overview`)
    let previous = settledAt
    let ready = true
    do {
      await nextFrame()
      ready = render(0)
      const now = performance.now()
      overviewFramesMs.push(now - previous)
      previous = now
    } while (previous - settledAt < overviewMs)
    const overview = { ...frameStats(overviewFramesMs), framesMs: overviewFramesMs }
    const begin = previous
    const framesMs: number[] = []
    let readyMs = 0
    let closeFinest = 0
    let emptyFrames = 0
    let lastSecond = -1
    for (;;) {
      await nextFrame()
      const t = Math.min(1, (performance.now() - begin) / routeMs)
      const nextReady = render(t)
      const now = performance.now()
      framesMs.push(now - previous)
      if (ready) readyMs += now - previous
      previous = now
      ready = nextReady
      if (!visible) emptyFrames++
      if (t >= .4 && t <= .6) closeFinest = Math.max(closeFinest, finest)
      const second = Math.floor(t * routeMs / 1000)
      if (second !== lastSecond) {
        update(`${name} · ${second} / ${routeMs / 1000} s · ${visible} tiles visible`)
        lastSecond = second
      }
      if (t >= 1) break
    }
    const elapsedMs = previous - begin
    return {
      name, loadMs, overview, ...frameStats(framesMs), peakMiB: peakBytes / MiB,
      readyPercent: 100 * readyMs / elapsedMs, maxSSE, overviewTiles, closeFinest,
      emptyFrames, elapsedMs, framesMs,
    }
  } finally {
    scene.primitives.remove(tiles)
  }
}

type Result = Awaited<ReturnType<typeof measure>> | { name: Variant, error: string }

function exportRun(data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `aukerman-${Date.now()}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

function makeViewer() {
  const viewer = new Cesium.Viewer('app', {
    useDefaultRenderLoop: false, useBrowserRecommendedResolution: true, globe: false,
    baseLayerPicker: false, skyBox: false, geocoder: false, homeButton: false,
    navigationHelpButton: false, timeline: false, animation: false, sceneModePicker: false,
    fullscreenButton: false, infoBox: false, selectionIndicator: false,
  })
  viewer.scene.rethrowRenderErrors = true
  viewer.scene.screenSpaceCameraController.enableInputs = false
  viewer.clock.currentTime = Cesium.JulianDate.fromIso8601('2026-06-21T17:00:00Z')
  viewer.resize()
  viewer.render()
  return viewer
}

export async function compare() {
  const cold = new URLSearchParams(location.search).get('cold')
  if (cold !== null) {
    if (cold !== 'original' && cold !== 'B') {
      document.body.textContent = 'Choose cold=original or cold=B'
      return
    }
    return coldOverview(cold)
  }
  document.title = 'Aukerman · Tile benchmark'
  document.body.classList.add('comparison')
  document.body.insertAdjacentHTML('afterbegin', `
    <main>
      <header><div><small>AUKERMAN / 3D TILES</small><h1>Texture benchmark</h1></div>
      <div class="actions"><button id="save" disabled>Export JSON</button><button id="start" disabled>Run comparison</button></div></header>
      <div class="layout">
        <div id="stage"><span id="waiting">Flight preview · 1280 × 720</span></div>
        <section><div id="status" role="status">Reading presets…</div>
        <div class="scroll"><table>
          <thead><tr><th>Preset</th><th>Disk MiB</th><th>Load s</th><th title="Overview FPS">Still</th><th title="Flight FPS">Flight</th><th>1% low</th><th>Peak MiB</th><th>Ready</th></tr></thead>
          <tbody></tbody>
        </table></div>
        <p>1280 × 720 · Local tiles only · Keep this tab visible. The next comparison reverses the order.</p>
        <p>Still measures FPS for 3 s at the overview. Flight and 1% low cover the 20 s route. Peak measures tileset memory. Ready shows the share of flight time with visible tiles and no pending tile work.</p>
        <div id="warnings" role="status"></div>
        <div id="views"></div></section>
      </div>
    </main>`)
  const stage = document.querySelector<HTMLElement>('#stage')!
  const app = document.querySelector<HTMLElement>('#app')!
  stage.append(app)
  const scale = () => { app.style.transform = `scale(${stage.clientWidth / 1280})` }
  new ResizeObserver(scale).observe(stage)
  scale()
  const start = document.querySelector<HTMLButtonElement>('#start')!
  const save = document.querySelector<HTMLButtonElement>('#save')!
  const status = document.querySelector<HTMLElement>('#status')!
  const body = document.querySelector('tbody')!
  const update = (s: string) => { status.textContent = s }
  let index: Index
  try {
    const response = await fetch('/tiles/bench/index.json', { cache: 'no-store' })
    if (!response.ok) throw Error()
    index = await response.json()
    if (!variants.every(name => index.bytes[name] > 0)) throw Error()
  } catch {
    update('No complete comparison found. Finish scripts/compress.sh and reload.')
    return
  }

  const rows = new Map<Variant, HTMLTableRowElement>()
  for (const name of variants) {
    const row = body.insertRow()
    rows.set(name, row)
    row.insertCell().textContent = name === 'original' ? 'Original' : name
    row.insertCell().textContent = (index.bytes[name] / MiB).toFixed(1)
    for (let i = 0; i < 6; i++) row.insertCell().textContent = '—'
    const links = document.createElement('div')
    const title = document.createElement('span')
    title.textContent = name === 'original' ? 'Original' : `${name} · ${index.settings.caps[name].join(' / ')}`
    links.append(title)
    for (const view of ['overview', 'detail']) {
      const link = document.createElement('a')
      link.href = `/?variant=${name}&view=${view}`
      link.textContent = view
      link.target = '_blank'
      link.rel = 'noopener'
      links.append(link)
    }
    document.querySelector('#views')!.append(links)
  }
  let viewer: Cesium.Viewer
  try {
    viewer = makeViewer()
  } catch (error) {
    update(`Could not start Cesium · ${error}`)
    return
  }
  const { width, height } = viewer.canvas
  const order = [...variants]
  update(`Ready · ${order.join(' → ')}`)
  start.disabled = false
  start.onclick = async () => {
    start.disabled = save.disabled = true
    document.querySelector('#waiting')?.remove()
    const warnings = document.querySelector<HTMLElement>('#warnings')!
    warnings.replaceChildren()
    const results: Result[] = []
    const run = { started: new Date().toISOString(), index, options, width, height, overviewMs, routeMs,
      userAgent: navigator.userAgent, order: [...order], results }
    const abort = new AbortController()
    const onHide = () => { if (document.hidden) abort.abort(Error('Tab hidden. Repeat the comparison.')) }
    document.addEventListener('visibilitychange', onHide)
    for (const row of rows.values()) {
      for (const cell of Array.from(row.cells).slice(2)) {
        cell.textContent = '—'
        cell.removeAttribute('title')
      }
    }
    try {
      for (const name of order) {
        const row = rows.get(name)!
        row.classList.add('active')
        try {
          const r = await measure(viewer, name, update, abort.signal)
          results.push(r)
          const issues = []
          if (r.emptyFrames) issues.push(`${r.emptyFrames} blank frames`)
          if (!r.closeFinest) issues.push('no LOD-0 tiles in close view')
          if (r.maxSSE > options.maximumScreenSpaceError) issues.push(`detail relaxed to SSE ${r.maxSSE.toFixed(1)}`)
          if (issues.length) {
            const line = document.createElement('div')
            line.textContent = `${name} · ${issues.join(' · ')}`
            warnings.append(line)
          }
          const values = [r.loadMs / 1000, r.overview.fps, r.fps, r.low1, r.peakMiB, r.readyPercent]
          values.forEach((v, i) => { row.cells[i + 2].textContent = v.toFixed(1) + (i === 5 ? '%' : '') })
        } catch (e) {
          results.push({ name, error: String(e) })
          row.cells[2].textContent = 'Failed'
          row.cells[2].title = String(e)
          console.error(name, e)
        } finally {
          row.classList.remove('active')
        }
        if (abort.signal.aborted) break
      }
      order.reverse()
      const failed = results.find(r => 'error' in r)
      update(failed && 'error' in failed ? `${failed.name} · ${failed.error}` : `Complete · Next run ${order.join(' → ')}`)
      save.onclick = () => exportRun(run)
    } finally {
      document.removeEventListener('visibilitychange', onHide)
      save.disabled = start.disabled = false
    }
  }
}

// The runner supplies a fresh browser and disables its HTTP cache per trial.
async function coldOverview(name: 'original' | 'B') {
  document.body.classList.add('comparison')
  document.body.insertAdjacentHTML('afterbegin', `<header>
    <button id="start">Load ${name} overview</button>
    <button id="save" disabled>Export JSON</button>
    <span id="status">Use a fresh browser with cache disabled for each run.</span>
  </header>`)
  const start = document.querySelector<HTMLButtonElement>('#start')!
  const save = document.querySelector<HTMLButtonElement>('#save')!
  const status = document.querySelector<HTMLElement>('#status')!
  const viewer = makeViewer()
  start.onclick = async () => {
    start.disabled = true
    status.textContent = 'Loading…'
    const { width, height } = viewer.canvas
    const samples: object[] = []
    const run = { name, width, height, options, samples, started: new Date().toISOString(),
      userAgent: navigator.userAgent, timeoutMs: 90000, outcome: 'error', error: '',
      manifestMs: null as number | null, loadMs: null as number | null, elapsedMs: 0 }
    let visible = 0, settled = 0, pending = 0, processing = 0
    let failure = ''
    let timer = 0
    const controller = new AbortController()
    const stop = (reason: string) => controller.abort(Error(reason))
    const onHide = () => { if (document.hidden) stop('Tab hidden') }
    document.addEventListener('visibilitychange', onHide)
    const started = performance.now()
    const elapsed = () => performance.now() - started
    async function load() {
      const tiles = await Cesium.Cesium3DTileset.fromUrl(tileUrl(name), options)
      if (controller.signal.aborted) { tiles.destroy(); return }
      run.manifestMs = elapsed()
      tiles.tileFailed.addEventListener((e: {url: string, message: string}) => {
        failure = e.url + ' ' + e.message
      })
      tiles.tileVisible.addEventListener(() => visible++)
      tiles.loadProgress.addEventListener((requests: number, work: number) => {
        pending = requests
        processing = work
      })
      viewer.scene.primitives.add(tiles)
      setPose(viewer, tiles, 0)
      const runtime = tiles as Cesium.Cesium3DTileset & { memoryAdjustedScreenSpaceError?: number }
      while (settled < 5) {
        await nextFrame()
        controller.signal.throwIfAborted()
        visible = 0
        viewer.render()
        const ms = elapsed()
        settled = visible && tiles.tilesLoaded ? settled + 1 : 0
        samples.push({ ms, visible, settled, loaded: tiles.tilesLoaded, pending, processing,
          MiB: tiles.totalMemoryUsageInBytes / MiB, adjustedSSE: runtime.memoryAdjustedScreenSpaceError ?? null })
        if (failure) throw Error(failure)
        if (ms >= run.timeoutMs) { stop('Timeout'); return }
        if (settled === 5) run.loadMs = ms
      }
      run.outcome = 'complete'
    }
    try {
      const interrupted = new Promise<never>((_, reject) => {
        controller.signal.onabort = () => reject(controller.signal.reason)
        timer = window.setTimeout(() => stop('Timeout'), run.timeoutMs)
      })
      await Promise.race([interrupted, load()])
    } catch (e) {
      run.error = String(e)
      if (controller.signal.reason?.message === 'Timeout') run.outcome = 'timeout'
    } finally {
      run.elapsedMs = elapsed()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onHide)
      status.textContent = run.loadMs === null ? run.error : `Overview settled in ${run.loadMs.toFixed(1)} ms`
      save.onclick = () => exportRun(run)
      save.disabled = false
    }
  }
}

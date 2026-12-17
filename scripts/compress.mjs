import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const caps = { A: [4096, 2048, 1024], B: [2048, 1024, 512], C: [1024, 512, 256] }
const source = 'public/tiles/tiles11'
const target = 'public/tiles/bench'
const work = '.tile-work'
const hash = data => createHash('sha256').update(data).digest('hex')
const read = path => JSON.parse(readFileSync(path, 'utf8'))
const mib = n => (n / 1048576).toFixed(1)
const version = tool => execFileSync(tool, ['--version'], { encoding: 'utf8' }).trim()

function save(path, value) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path + '.tmp', JSON.stringify(value, null, 2) + '\n')
  renameSync(path + '.tmp', path)
}

// Walk the manifest, not the directory. Extra and stale files must never enter the totals.
function inventory(dir, ext) {
  const manifest = read(join(dir, 'tileset.json'))
  const files = new Map()
  function visit(tile) {
    if (tile.transform === null) delete tile.transform
    if (tile.content) {
      const uri = tile.content.uri
      const match = /^LOD-([012])\/[\w.-]+\.(glb|b3dm)$/.exec(uri)
      if (!match || match[2] !== ext || files.has(uri)) throw Error(`Unexpected or duplicate tile: ${uri}`)
      const data = readFileSync(join(dir, uri))
      if (data.toString('ascii', 0, 4) !== (ext === 'glb' ? 'glTF' : 'b3dm') ||
          data.readUInt32LE(8) !== data.length) throw Error(`Invalid tile header: ${uri}`)
      files.set(uri, { lod: Number(match[1]), bytes: data.length, sha: hash(data) })
    }
    tile.children?.forEach(visit)
  }
  visit(manifest.root)
  if (!files.size) throw Error(`No tiles found in ${dir}`)
  const bytes = [...files.values()].reduce((n, file) => n + file.bytes, statSync(join(dir, 'tileset.json')).size)
  return { manifest, files, bytes }
}

function checkOutput(data, cap) {
  if (data.toString('ascii', 0, 4) !== 'glTF' || data.readUInt32LE(8) !== data.length)
    throw Error('Invalid output GLB')
  const end = 20 + data.readUInt32LE(12)
  const gltf = JSON.parse(data.toString('utf8', 20, end))
  for (const name of ['KHR_texture_basisu', 'KHR_mesh_quantization', 'EXT_meshopt_compression']) {
    if (!gltf.extensionsRequired?.includes(name)) throw Error(`Missing ${name}`)
  }
  if (!gltf.images?.length) throw Error('Missing textures')
  for (const image of gltf.images) {
    const view = gltf.bufferViews[image.bufferView]
    const offset = end + 8 + (view.byteOffset ?? 0)
    const width = data.readUInt32LE(offset + 20)
    const height = data.readUInt32LE(offset + 24)
    if (image.mimeType !== 'image/ktx2' || !width || !height || Math.max(width, height) > cap)
      throw Error(`Unexpected texture ${width}x${height} (${image.mimeType}), cap ${cap}`)
  }
}

function encode(input, output, cap, temp) {
  const resized = join(temp, 'resized.glb')
  const ktx = join(temp, 'ktx.glb')
  const final = join(temp, 'final.glb')
  const run = (...args) => execFileSync('gltf-transform', args, { stdio: ['ignore', 'ignore', 'inherit'] })
  run('resize', input, resized, '--width', String(cap), '--height', String(cap))
  run('etc1s', resized, ktx, '--quality', '128')
  run('meshopt', ktx, final, '--level', 'high', '--quantize-position', '14')
  const data = readFileSync(final)
  checkOutput(data, cap)
  mkdirSync(dirname(output), { recursive: true })
  renameSync(final, output)
  return hash(data)
}

function main() {
  if (process.argv.slice(2).some(arg => arg !== '--plan')) throw Error('Usage: scripts/compress.sh [--plan]')
  const settings = { caps, quality: 128, meshopt: 'high', positionBits: 14,
    cli: version('gltf-transform'), ktx: version('ktx') }
  if (settings.cli !== '4.5.1') throw Error('Expected glTF-Transform 4.5.1')
  const [, major, minor] = /(\d+)\.(\d+)/.exec(settings.ktx) ?? []
  if (!(+major > 4 || (+major === 4 && +minor >= 4))) throw Error('Install KTX-Software 4.4 or newer')
  const base = inventory('public/tiles/model', 'b3dm')
  const { manifest, files } = inventory(source, 'glb')
  if (manifest.asset.version !== '1.1' || files.size !== base.files.size ||
      [...files.keys()].some(uri => !base.files.has(uri.replace(/\.glb$/, '.b3dm'))) ||
      JSON.stringify(manifest.root.transform) !== JSON.stringify(base.manifest.root.transform))
    throw Error('Check the upgrade. Tile paths or root transform differ from the corrected original.')
  const total = files.size * Object.keys(caps).length
  console.log(`${files.size} input tiles × 3 presets = ${total} outputs`, settings)
  if (process.argv.includes('--plan')) return

  const build = hash(JSON.stringify([settings, manifest, [...files], [...base.files], hash(readFileSync(new URL(import.meta.url)))]))
  const report = { build, settings, count: files.size, bytes: { original: base.bytes } }
  const statePath = join(work, 'progress.json')
  const previous = existsSync(statePath) ? read(statePath) : null
  const state = previous?.build === build ? previous : { build, outputs: {} }
  const temp = join(work, String(process.pid))
  mkdirSync(temp, { recursive: true })
  let step = 0
  try {
    // Only a complete, consistent set gets a benchmark index.
    rmSync(join(target, 'index.json'), { force: true })
    for (const [name, limits] of Object.entries(caps)) {
      const dir = join(target, name)
      let bytes = 0
      for (const [uri, { lod }] of files) {
        const key = join(name, uri)
        const output = join(target, key)
        const cached = state.outputs[key] && existsSync(output) && hash(readFileSync(output)) === state.outputs[key]
        console.log(`[${++step}/${total}] ${key}  ${limits[lod]}px  ${cached ? 'verified' : 'encoding'}`)
        if (!cached) {
          state.outputs[key] = encode(join(source, uri), output, limits[lod], temp)
          save(statePath, state)
        }
        bytes += statSync(output).size
      }
      const path = join(dir, 'tileset.json')
      save(path, manifest)
      report.bytes[name] = bytes + statSync(path).size
      console.log(`${name} complete: ${mib(report.bytes[name])} MiB`)
    }
    save(join(target, 'index.json'), report)
    console.table(Object.fromEntries(Object.entries(report.bytes).map(([name, bytes]) => [name, { MiB: mib(bytes), tiles: files.size }])))
    console.log('Ready. Start npm run dev and open /?bench')
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

try { main() } catch (e) {
  console.error(`Stopped: ${e.message}\nFix the issue and rerun scripts/compress.sh to resume.`)
  process.exitCode = 1
}

/**
 * Paquets d'envoi pour les portails retenus (v5.6, Playgama en v6.4) :
 *   npm run release:portals
 *   npm run release:portals -- --gd-id <gameId GameDistribution> --y8-game <Game ID Y8> --y8-app <App ID Y8>
 *   npm run release:portals -- --only playgama   (un seul portail)
 *
 * Pour chaque portail, le dossier release/<portail>/ contient :
 *   - <portail>-game.zip : le jeu (index.html à la racine), prêt à téléverser ;
 *   - les images de la fiche aux formats du portail (dépôt privé private-assets,
 *     catapulte-mania/store/portals/ ; les textes restent dans docs/store/portals/LISTINGS/) ;
 *   - les captures de jeu communes ;
 *   - LISTING.md : les textes de la fiche et la marche à suivre.
 *
 * GameDistribution et Y8 donnent leurs identifiants dans leur tableau de bord,
 * APRÈS la création du jeu : relancer alors la commande avec ces identifiants.
 * Sans eux, le jeu est construit sans publicité pour ces deux portails.
 */
import { execSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateRawSync } from 'node:zlib'
import { argumentsOrExit, readReleaseArguments } from './arguments.mjs'
import { FOLDER, localCheckout } from './private-assets.mjs'

// Identifiants et portail lus à la porte (v6.3.1, voir arguments.mjs) : un argument inconnu,
// répété, sans valeur ou mal formé arrête tout (code 2) avant le premier build.
const ids = argumentsOrExit(
  () => readReleaseArguments(process.argv.slice(2)),
  'Usage : npm run release:portals [-- --gd-id <id GameDistribution> --y8-game <Game ID Y8> --y8-app <App ID Y8> --only <portail>]',
)
const only = ids.only

/** Portail → cible de build et variables d'environnement. */
const PLATFORMS = [
  { id: 'itchio', target: 'standalone', env: {} },
  { id: 'newgrounds', target: 'standalone', env: {} },
  { id: 'gamedistribution', target: 'gamedistribution', env: { CTC_GAME_ID: ids.gd } },
  { id: 'gamepix', target: 'gamepix', env: {} },
  { id: 'y8', target: 'y8', env: { CTC_GAME_ID: ids.y8Game, CTC_APP_ID: ids.y8App } },
  // Playgama (v6.4) : aucun lien vers l'extérieur, donc pas de page de confidentialité à part
  // (elle est dans le jeu) ; l'archive porte la version (règle Playgama).
  { id: 'playgama', target: 'playgama', env: {}, drop: ['privacy.html'], zip: (v) => `catapulte-mania-playgama-${v}.zip` },
]
if (only && !PLATFORMS.some((p) => p.id === only)) throw new Error(`portail inconnu : ${only}`)
const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const OUT = join(ROOT, 'release')
/** Les textes des fiches restent ici ; les images et vidéos sont nos composants, dans le dépôt privé. */
const LISTINGS = join(ROOT, 'docs/store/portals/LISTINGS')
const PRIVATE = localCheckout(ROOT, process.env)
if (!PRIVATE) {
  throw new Error('images des fiches introuvables : cloner adamrodwebdev/private-assets à côté du dossier du jeu, ou PRIVATE_ASSETS_DIR')
}
const STORE = join(PRIVATE, FOLDER, 'store/portals')
if (!existsSync(join(STORE, 'screenshots'))) throw new Error(`images des fiches introuvables dans ${STORE}`)

/* ---------- Zip minimal (sans dépendance) ---------- */
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buf) => {
  let c = 0xffffffff
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function zipDir(dir, file) {
  const files = []
  const walk = (d) => readdirSync(d).forEach((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : files.push(join(d, f))))
  walk(dir)
  const chunks = []
  const central = []
  let offset = 0
  for (const f of files.sort()) {
    const name = Buffer.from(relative(dir, f).split('\\').join('/'))
    const data = readFileSync(f)
    const packed = deflateRawSync(data, { level: 9 })
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6) // noms en UTF-8
    local.writeUInt16LE(8, 8) // deflate
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(packed.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    chunks.push(local, name, packed)
    const head = Buffer.alloc(46)
    head.writeUInt32LE(0x02014b50, 0)
    head.writeUInt16LE(20, 4)
    head.writeUInt16LE(20, 6)
    head.writeUInt16LE(0x0800, 8)
    head.writeUInt16LE(8, 10)
    head.writeUInt32LE(crc, 16)
    head.writeUInt32LE(packed.length, 20)
    head.writeUInt32LE(data.length, 24)
    head.writeUInt16LE(name.length, 28)
    head.writeUInt32LE(offset, 42)
    central.push(head, name)
    offset += 30 + name.length + packed.length
  }
  const cd = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(cd.length, 12)
  end.writeUInt32LE(offset, 16)
  writeFileSync(file, Buffer.concat([...chunks, cd, end]))
  return files.length
}

/* ---------- Construction ---------- */
if (only) rmSync(join(OUT, only), { recursive: true, force: true })
else rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
const built = new Map()
for (const p of PLATFORMS.filter((p) => !only || p.id === only)) {
  const key = `${p.target}:${JSON.stringify(p.env)}`
  if (!built.has(key)) {
    console.log(`→ build ${p.target}`)
    execSync(`npx vite build --mode ${p.target}`, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...p.env } })
    const snapshot = join(OUT, `.build-${built.size}`)
    cpSync(join(ROOT, `dist-${p.target}`), snapshot, { recursive: true })
    // Fichiers propres à notre site (hébergeur, application installable, fiche) : inutiles sur un portail.
    for (const f of ['_headers', 'manifest.webmanifest', 'og-image.png', 'screenshots', ...(p.drop ?? [])]) rmSync(join(snapshot, f), { recursive: true, force: true })
    built.set(key, snapshot)
  }
  const dir = join(OUT, p.id)
  mkdirSync(dir, { recursive: true })
  const zipName = p.zip ? p.zip(VERSION) : `${p.id}-game.zip`
  const n = zipDir(built.get(key), join(dir, zipName))
  if (existsSync(join(STORE, p.id))) cpSync(join(STORE, p.id), join(dir, 'images'), { recursive: true })
  cpSync(join(STORE, 'screenshots'), join(dir, 'screenshots'), { recursive: true })
  if (existsSync(join(LISTINGS, `${p.id}.md`))) cpSync(join(LISTINGS, `${p.id}.md`), join(dir, 'LISTING.md'))
  const kb = Math.round(statSync(join(dir, zipName)).size / 1024)
  const missing = (p.id === 'gamedistribution' && !ids.gd) || (p.id === 'y8' && !ids.y8Game) ? ' — SANS identifiant : publicité désactivée' : ''
  console.log(`✓ ${p.id} : ${n} fichiers, ${kb} Ko${missing}`)
}
for (const d of built.values()) rmSync(d, { recursive: true, force: true })
console.log(`\nPaquets prêts dans ${relative(process.cwd(), OUT) || OUT}/`)

const express = require('express')
const { getDb } = require('../db/database')
const { requireAuth, requireAdmin } = require('../middleware/auth')

// Content library: features, items and spells prepared by admins, plus race/class bundles of them.
// Everyone logged in can read it (to import into a sheet); only admins can change it.
const router = express.Router()

const KINDS = ['feature', 'item', 'spell', 'race', 'class']
// What each bundle kind may contain
const BUNDLE_KINDS = { race: ['feature'], class: ['feature', 'spell'] }
const MAX_BATCH = 5000

const str = (v, max = 200) => String(v ?? '').trim().slice(0, max)
const strList = v => [...new Set((Array.isArray(v) ? v : []).map(s => str(s)).filter(Boolean))]
const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v)
const parse = s => { try { const v = JSON.parse(s); return isObject(v) ? v : {} } catch { return {} } }

class BadRequest extends Error {}

function cleanMeta(db, kind, meta) {
  const m = isObject(meta) ? meta : {}
  switch (kind) {
    case 'feature':
      return { races: strList(m.races), backgrounds: strList(m.backgrounds), classes: strList(m.classes), subclasses: strList(m.subclasses), feat: !!m.feat }
    case 'item':  return { rarity: str(m.rarity) }
    case 'spell': return { classes: strList(m.classes) }
    default: {
      const kindOf = db.prepare('SELECT kind FROM library_entries WHERE id = ?').pluck()
      const seen = new Set()
      const entries = []
      for (const e of Array.isArray(m.entries) ? m.entries : []) {
        const id = parseInt(e?.id)
        if (!BUNDLE_KINDS[kind].includes(kindOf.get(id))) throw new BadRequest('The bundle contains an entry that no longer exists')
        const level    = Math.min(20, Math.max(1, parseInt(e.level) || 1))
        const subclass = kind === 'class' ? str(e.subclass) : ''
        // The same entry may be granted by several subclasses, but only once by each
        const key = `${id}|${subclass.toLowerCase()}`
        if (seen.has(key)) continue
        seen.add(key)
        entries.push(kind === 'class' ? { id, level, subclass } : { id })
      }
      return { entries }
    }
  }
}

function readBody(db, body, kind) {
  const name = str(body?.name)
  if (!name) throw new BadRequest('Name is required')
  if (!isObject(body.data)) throw new BadRequest('Invalid entry data')
  let sourceId = null
  if (body.source_id !== null && body.source_id !== undefined && body.source_id !== '') {
    sourceId = parseInt(body.source_id)
    if (!db.prepare('SELECT 1 FROM library_sources WHERE id = ?').get(sourceId)) throw new BadRequest('Unknown source')
  }
  return { name, sourceId, meta: JSON.stringify(cleanMeta(db, kind, body.meta)), data: JSON.stringify({ ...body.data, name }) }
}

const full = row => ({ id: row.id, kind: row.kind, name: row.name, source_id: row.source_id, meta: parse(row.meta), data: parse(row.data) })

// List rows carry only what the filters need (descriptions and effects are fetched per entry)
function slim(row) {
  const { data, ...rest } = full(row)
  if (row.kind === 'item')  rest.type = data.type || 'misc'
  if (row.kind === 'spell') { rest.level = parseInt(data.level) || 0; rest.school = data.school || '' }
  return rest
}

const handle = fn => (req, res) => {
  try { fn(req, res, getDb()) } catch (err) {
    if (err instanceof BadRequest) return res.status(400).json({ error: err.message })
    if (String(err.message).includes('UNIQUE')) return res.status(409).json({ error: 'That tag is already used by another source' })
    throw err
  }
}

// ── Sources ────────────────────────────────────────────────────────────────

function readSource(body) {
  const name = str(body?.name), tag = str(body?.tag, 20)
  if (!name || !tag) throw new BadRequest('A source needs a full name and a tag')
  return { name, tag }
}

router.post('/sources', requireAdmin, handle((req, res, db) => {
  const { name, tag } = readSource(req.body)
  const r = db.prepare('INSERT INTO library_sources (name, tag) VALUES (?, ?)').run(name, tag)
  res.status(201).json({ id: Number(r.lastInsertRowid), name, tag })
}))

router.put('/sources/:id', requireAdmin, handle((req, res, db) => {
  const { name, tag } = readSource(req.body)
  const r = db.prepare('UPDATE library_sources SET name = ?, tag = ? WHERE id = ?').run(name, tag, req.params.id)
  if (!r.changes) return res.status(404).json({ error: 'Source not found' })
  res.json({ ok: true })
}))

// Entries of a deleted source stay, without a source (ON DELETE SET NULL)
router.delete('/sources/:id', requireAdmin, handle((req, res, db) => {
  const r = db.prepare('DELETE FROM library_sources WHERE id = ?').run(req.params.id)
  if (!r.changes) return res.status(404).json({ error: 'Source not found' })
  res.json({ ok: true })
}))

// ── Entries ────────────────────────────────────────────────────────────────

router.get('/', requireAuth, handle((req, res, db) => {
  res.json({
    sources: db.prepare('SELECT id, name, tag FROM library_sources ORDER BY name COLLATE NOCASE').all(),
    entries: db.prepare('SELECT * FROM library_entries ORDER BY name COLLATE NOCASE, id').all().map(slim),
  })
}))

// Full entries by id, for importing. Unknown ids are skipped.
router.post('/batch', requireAuth, handle((req, res, db) => {
  const ids = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids.map(n => parseInt(n)).filter(Number.isInteger))] : []
  if (ids.length > MAX_BATCH) throw new BadRequest('Too many entries requested')
  const get = db.prepare('SELECT * FROM library_entries WHERE id = ?')
  res.json(ids.map(id => get.get(id)).filter(Boolean).map(full))
}))

router.get('/:id', requireAuth, handle((req, res, db) => {
  const row = db.prepare('SELECT * FROM library_entries WHERE id = ?').get(req.params.id)
  if (!row) return res.status(404).json({ error: 'Entry not found' })
  res.json(full(row))
}))

router.post('/', requireAdmin, handle((req, res, db) => {
  const kind = req.body?.kind
  if (!KINDS.includes(kind)) throw new BadRequest('Invalid entry kind')
  const e = readBody(db, req.body, kind)
  const r = db.prepare('INSERT INTO library_entries (kind, name, source_id, meta, data) VALUES (?, ?, ?, ?, ?)')
    .run(kind, e.name, e.sourceId, e.meta, e.data)
  res.status(201).json(slim(db.prepare('SELECT * FROM library_entries WHERE id = ?').get(r.lastInsertRowid)))
}))

// The kind of an entry never changes
router.put('/:id', requireAdmin, handle((req, res, db) => {
  const row = db.prepare('SELECT kind FROM library_entries WHERE id = ?').get(req.params.id)
  if (!row) return res.status(404).json({ error: 'Entry not found' })
  const e = readBody(db, req.body, row.kind)
  db.prepare('UPDATE library_entries SET name = ?, source_id = ?, meta = ?, data = ? WHERE id = ?')
    .run(e.name, e.sourceId, e.meta, e.data, req.params.id)
  res.json(slim(db.prepare('SELECT * FROM library_entries WHERE id = ?').get(req.params.id)))
}))

// Deleting an entry also takes it out of the bundles that contain it. Sheets that imported it keep their copy.
router.delete('/:id', requireAdmin, handle((req, res, db) => {
  const id = parseInt(req.params.id)
  const found = db.transaction(() => {
    if (!db.prepare('DELETE FROM library_entries WHERE id = ?').run(id).changes) return false
    const update = db.prepare('UPDATE library_entries SET meta = ? WHERE id = ?')
    for (const b of db.prepare("SELECT id, meta FROM library_entries WHERE kind IN ('race', 'class')").all()) {
      const meta = parse(b.meta)
      const entries = (meta.entries || []).filter(e => e.id !== id)
      if (entries.length !== (meta.entries || []).length) update.run(JSON.stringify({ ...meta, entries }), b.id)
    }
    return true
  })()
  if (!found) return res.status(404).json({ error: 'Entry not found' })
  res.json({ ok: true })
}))

module.exports = router

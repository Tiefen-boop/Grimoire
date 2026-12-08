const express = require('express')
const { getDb } = require('../db/database')
const { requireAuth, requireAdmin } = require('../middleware/auth')

// Content library: features, items and spells prepared by admins. Races, classes and backgrounds are made from the tags
// on them: a "group" (race, class, background, or a subrace/subclass, which has a parent) holds its own settings, and its
// contents are whatever is tagged with it. Everyone logged in can read the library (to import into a sheet); only admins can change it.
const router = express.Router()

const KINDS = ['feature', 'item', 'spell', 'race', 'class', 'background']
const COINS = ['copper', 'silver', 'electrum', 'gold', 'platinum']
const MAX_BATCH = 5000

const str = (v, max = 200) => String(v ?? '').trim().slice(0, max)
const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v)
const parse = s => { try { const v = JSON.parse(s); return isObject(v) ? v : {} } catch { return {} } }

class BadRequest extends Error {}

const isGroup = kind => kind === 'race' || kind === 'class' || kind === 'background'
const idList  = v => [...new Set((Array.isArray(v) ? v : []).map(n => parseInt(n)).filter(Number.isInteger))]
const levelOf = v => { const n = parseInt(v); return Number.isFinite(n) ? Math.min(20, Math.max(1, n)) : null }

function findGroup(db, kind, parent, name, exceptId = 0) {
  return db.prepare('SELECT id, meta FROM library_entries WHERE kind = ? AND name = ? COLLATE NOCASE AND id <> ?').all(kind, name, exceptId)
    .find(r => (parse(r.meta).parent || null) === (parent || null))?.id
}

function checkParent(db, kind, parent) {
  if (!parent) return null
  if (kind === 'background') throw new BadRequest("A background can't be part of another")
  const row = db.prepare('SELECT id, meta FROM library_entries WHERE id = ? AND kind = ?').get(parent, kind)
  if (!row) throw new BadRequest(`That ${kind} no longer exists`)
  if (parse(row.meta).parent) throw new BadRequest(`A sub${kind} can't have a sub${kind}`)
  return row.id
}

function checkClassData(data) {
  if (!/^\d*d\d+$/i.test(str(data.hit_die))) throw new BadRequest('A class needs a hit die')
  if (!levelOf(data.subclass_level)) throw new BadRequest('A class needs the level at which its subclass is chosen')
}

// A background's equipment: rows with one or more options to choose from, each option one or more items.
// An item is a library item (id, optionally called something else) or just a name.
function cleanBackground(db, data) {
  const isItem = db.prepare("SELECT 1 FROM library_entries WHERE id = ? AND kind = 'item'")
  const list = v => (Array.isArray(v) ? v : [])
  const item = i => {
    const id = parseInt(i?.id), amount = parseInt(i?.amount)
    return { id: Number.isInteger(id) && isItem.get(id) ? id : null, name: str(i?.name), amount: amount > 0 ? amount : null }
  }
  const items = list(data.items).map(row => ({
    label: str(row?.label),
    options: list(row?.options).map(o => list(o).map(item).filter(i => i.id || i.name)).filter(o => o.length),
  })).filter(row => row.options.length)
  const coins = {}
  for (const c of COINS) { const n = parseInt(data.coins?.[c]); if (n > 0) coins[c] = n }
  return { ...data, items, coins }
}

// Make the races/classes/backgrounds that were tagged but don't exist yet. `create`: [{ key, kind, name, parent (id or key), data }], parents first.
// Returns a function turning a tag reference (id or key) into an id.
function createGroups(db, create, sourceId) {
  const ids = new Map()
  const resolve = ref => ids.get(String(ref)) ?? (/^\d+$/.test(String(ref)) ? parseInt(ref) : null)
  for (const g of Array.isArray(create) ? create : []) {
    const name = str(g?.name)
    if (!isGroup(g?.kind) || !name) throw new BadRequest('Invalid tag')
    const hasParent = g.parent !== null && g.parent !== undefined && g.parent !== ''
    const parent = hasParent ? checkParent(db, g.kind, resolve(g.parent)) : null
    if (hasParent && !parent) throw new BadRequest('Invalid tag')
    let id = findGroup(db, g.kind, parent, name)   // another admin may have made it meanwhile
    if (!id) {
      const data = { ...(isObject(g.data) ? g.data : {}), name }
      if (g.kind === 'class' && !parent) checkClassData(data)
      id = Number(db.prepare('INSERT INTO library_entries (kind, name, source_id, meta, data) VALUES (?, ?, ?, ?, ?)')
        .run(g.kind, name, sourceId, JSON.stringify(g.kind === 'race' ? { parent, order: [], exclude: [] } : g.kind === 'background' ? { order: [] } : { parent }),
          JSON.stringify(g.kind === 'background' ? cleanBackground(db, data) : data)).lastInsertRowid)
    }
    ids.set(String(g.key), id)
  }
  return resolve
}

function cleanMeta(db, kind, meta, resolve, old) {
  const m = isObject(meta) ? meta : {}
  const kindOf = db.prepare('SELECT kind, meta FROM library_entries WHERE id = ?')
  const groupId = (ref, groupKind, baseOnly) => {
    const id = resolve(ref)
    const row = id ? kindOf.get(id) : null
    if (row?.kind !== groupKind || (baseOnly && parse(row.meta).parent)) throw new BadRequest(`It's tagged with a ${groupKind} that no longer exists`)
    return id
  }
  const groupIds = (v, groupKind, baseOnly) => [...new Set((Array.isArray(v) ? v : []).map(ref => groupId(ref, groupKind, baseOnly)))]
  // [{ id, level }]: granted by the class/subclass at that level. No level: tagged only (a choice, not granted by itself).
  const levelTags = (v, needLevel) => {
    const tags = new Map()
    for (const t of Array.isArray(v) ? v : []) {
      const level = levelOf(t?.level)
      if (needLevel && !level) throw new BadRequest('Granted spells need a level')
      tags.set(groupId(t?.id, 'class'), level)
    }
    return [...tags].map(([id, level]) => ({ id, level }))
  }
  switch (kind) {
    case 'feature':
      return { races: groupIds(m.races, 'race'), classes: levelTags(m.classes), backgrounds: groupIds(m.backgrounds, 'background'), feat: !!m.feat }
    case 'item':  return { rarity: str(m.rarity) }
    // classes: whose spell list it's on; grants: classes/subclasses that always have it
    case 'spell': return { classes: groupIds(m.classes, 'class', true), grants: levelTags(m.grants, true) }
    case 'background': return { order: idList(m.order) }
    default: {
      // A group's parent never changes
      const parent = old ? parse(old.meta).parent || null : checkParent(db, kind, parseInt(m.parent) || null)
      return kind === 'race' ? { parent, order: idList(m.order), exclude: old ? parse(old.meta).exclude || [] : [] }
        : parent ? { parent } : { parent, order: idList(m.order) }
    }
  }
}

function readBody(db, body, kind, old) {
  const name = str(body?.name)
  if (!name) throw new BadRequest('Name is required')
  if (!isObject(body.data)) throw new BadRequest('Invalid entry data')
  let sourceId = null
  if (body.source_id !== null && body.source_id !== undefined && body.source_id !== '') {
    sourceId = parseInt(body.source_id)
    if (!db.prepare('SELECT 1 FROM library_sources WHERE id = ?').get(sourceId)) throw new BadRequest('Unknown source')
  }
  const resolve = createGroups(db, isGroup(kind) ? [] : body.create, sourceId)
  const meta = cleanMeta(db, kind, body.meta, resolve, old)
  if (isGroup(kind)) {
    if (findGroup(db, kind, meta.parent, name, old?.id)) throw new BadRequest(`There is already a ${meta.parent ? 'sub' : ''}${kind} called ${name}`)
    if (kind === 'class' && !meta.parent) checkClassData(body.data)
  }
  const data = kind === 'background' ? cleanBackground(db, body.data) : body.data
  return { name, sourceId, meta: JSON.stringify(meta), data: JSON.stringify({ ...data, name }) }
}

// ── Reading: what the tags say ─────────────────────────────────────────────

const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id - b.id

// Looks up groups and their contents among all entries
function tagIndex(db) {
  const rows = db.prepare("SELECT id, kind, name, meta FROM library_entries WHERE kind <> 'item'").all().map(r => ({ ...r, meta: parse(r.meta) }))
  const groups = new Map(rows.filter(r => isGroup(r.kind)).map(r => [r.id, r]))
  const children = new Map()   // parent id → its subraces/subclasses
  const tagged   = new Map()   // group id → [{ row, level }] (no level: a choice)
  const push = (map, key, v) => map.has(key) ? map.get(key).push(v) : map.set(key, [v])
  for (const g of groups.values()) if (g.meta.parent) push(children, g.meta.parent, g)
  for (const row of rows) {
    if (row.kind === 'feature') {
      for (const id of row.meta.races || [])  push(tagged, id, { row })
      for (const t of row.meta.classes || []) push(tagged, t.id, { row, level: t.level })
      for (const id of row.meta.backgrounds || []) push(tagged, id, { row })
    }
    if (row.kind === 'spell') for (const t of row.meta.grants || []) push(tagged, t.id, { row, level: t.level })
  }
  const subsOf  = id => (children.get(id) || []).sort(byName)
  const parentOf = g => groups.get(g.meta.parent)
  // "Elf", "Elf (Wood)"
  const label   = g => { const p = parentOf(g); return p ? `${p.name} (${g.name})` : g.name }

  // A subrace can drop features of its base race
  const excludes = (g, id) => (g.meta.exclude || []).includes(id)
  // A race's or background's features in import order: its saved order, then untouched ones (the base race's first)
  function raceContents(g) {
    const parent = parentOf(g)
    const own  = (tagged.get(g.id) || []).map(t => t.row)
    const inherited = (parent ? tagged.get(parent.id) || [] : []).map(t => t.row).filter(r => !own.includes(r))
    const base = inherited.filter(r => !excludes(g, r.id))
    const sort = (list, order = []) => {
      const rank = r => { const i = order.indexOf(r.id); return i < 0 ? order.length : i }
      return [...list].sort((a, b) => rank(a) - rank(b))
    }
    const untouched = [...sort(base.sort(byName), parent?.meta.order), ...own.sort(byName)]
    return {
      entries:  sort(untouched, g.meta.order).map(r => ({ id: r.id, group: own.includes(r) ? g.id : parent.id })),
      excluded: inherited.filter(r => excludes(g, r.id)).map(r => ({ id: r.id })),
    }
  }
  // `group` is the class or subclass that the tag is of. Choices aren't granted by themselves.
  function classContents(g) {
    const order = (parentOf(g) || g).meta.order || []
    const rank  = e => { const i = order.indexOf(e.id); return i < 0 ? order.length : i }
    const all = [g, ...subsOf(g.id)].flatMap(x => (tagged.get(x.id) || [])
      .map(t => ({ id: t.row.id, level: t.level, subclass: x === g ? '' : x.name, group: x.id })))
    return { entries: all.filter(e => e.level).sort((a, b) => a.level - b.level || rank(a) - rank(b)), choices: all.filter(e => !e.level) }
  }

  // Adds what the tags mean to an entry that is sent to the client
  return entry => {
    const m = entry.meta
    if (isGroup(entry.kind)) {
      const g = groups.get(entry.id)
      const subs = subsOf(g.id).map(s => ({ id: s.id, name: s.name }))
      const parent = parentOf(g)
      return { ...entry, label: label(g), parent_name: parent?.name || '', subs, ...(g.kind === 'class' ? classContents(g) : raceContents(g)) }
    }
    if (entry.kind === 'feature') {
      const races   = (m.races || []).map(id => groups.get(id)).filter(Boolean)
      const classes = (m.classes || []).map(t => groups.get(t.id)).filter(Boolean)
      const backgrounds = (m.backgrounds || []).map(id => groups.get(id)).filter(Boolean)
      return { ...entry, tags: {
        // Filtering: a base race covers its subraces, and a subrace has its base race's features too
        races:      [...new Set(races.flatMap(g => g.meta.parent ? [label(g), parentOf(g)?.name] : [g.name, ...subsOf(g.id).filter(s => !excludes(s, entry.id)).map(label)]))].filter(Boolean),
        classes:    [...new Set(classes.map(g => (parentOf(g) || g).name))],
        subclasses: [...new Set(classes.filter(g => g.meta.parent).map(g => g.name))],
        backgrounds: backgrounds.map(g => g.name),
        shown:      [...classes, ...races, ...backgrounds].map(g => {
          const without = g.kind === 'race' ? subsOf(g.id).filter(s => excludes(s, entry.id)).map(s => s.name) : []
          return label(g) + (without.length ? ` (except ${without.join(', ')})` : '')
        }),
        origin:     classes.length ? (classes.find(g => g.meta.parent) || classes[0]).name : races.length ? label(races[0]) : backgrounds[0]?.name || '',
      } }
    }
    if (entry.kind === 'spell') return { ...entry, tags: { classes: (m.classes || []).map(id => groups.get(id)?.name).filter(Boolean) } }
    return entry
  }
}

const full = row => ({ id: row.id, kind: row.kind, name: row.name, source_id: row.source_id, meta: parse(row.meta), data: parse(row.data) })

// List rows carry only what the filters need (descriptions and effects are fetched per entry)
function slim(row) {
  const { data, ...rest } = full(row)
  if (row.kind === 'item')  rest.type = data.type || 'misc'
  if (row.kind === 'spell') { rest.level = parseInt(data.level) || 0; rest.school = data.school || '' }
  if (row.kind === 'class') rest.subclass_level = levelOf(data.subclass_level)
  if (row.kind === 'background') rest.items = data.items || []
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
    entries: db.prepare('SELECT * FROM library_entries ORDER BY name COLLATE NOCASE, id').all().map(slim).map(tagIndex(db)),
  })
}))

// Full entries by id, for importing. Unknown ids are skipped.
router.post('/batch', requireAuth, handle((req, res, db) => {
  const ids = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids.map(n => parseInt(n)).filter(Number.isInteger))] : []
  if (ids.length > MAX_BATCH) throw new BadRequest('Too many entries requested')
  const get = db.prepare('SELECT * FROM library_entries WHERE id = ?')
  res.json(ids.map(id => get.get(id)).filter(Boolean).map(full).map(tagIndex(db)))
}))

router.get('/:id', requireAuth, handle((req, res, db) => {
  const row = db.prepare('SELECT * FROM library_entries WHERE id = ?').get(req.params.id)
  if (!row) return res.status(404).json({ error: 'Entry not found' })
  res.json(tagIndex(db)(full(row)))
}))

// `create` holds the races/classes/backgrounds to make along with the entry, for tags that don't exist yet
router.post('/', requireAdmin, handle((req, res, db) => {
  const kind = req.body?.kind
  if (!KINDS.includes(kind)) throw new BadRequest('Invalid entry kind')
  const id = db.transaction(() => {
    const e = readBody(db, req.body, kind)
    return db.prepare('INSERT INTO library_entries (kind, name, source_id, meta, data) VALUES (?, ?, ?, ?, ?)')
      .run(kind, e.name, e.sourceId, e.meta, e.data).lastInsertRowid
  })()
  res.status(201).json({ id: Number(id) })
}))

// The kind of an entry never changes
router.put('/:id', requireAdmin, handle((req, res, db) => {
  const row = db.prepare('SELECT id, kind, meta FROM library_entries WHERE id = ?').get(req.params.id)
  if (!row) return res.status(404).json({ error: 'Entry not found' })
  db.transaction(() => {
    const e = readBody(db, req.body, row.kind, row)
    db.prepare('UPDATE library_entries SET name = ?, source_id = ?, meta = ?, data = ? WHERE id = ?')
      .run(e.name, e.sourceId, e.meta, e.data, row.id)
    // A subclass's features are ordered among its class's: put them in the new order on the places they have there
    const { parent } = parse(row.meta), order = idList(req.body.meta?.order)
    if (row.kind === 'class' && parent && order.length) {
      const meta = parse(db.prepare('SELECT meta FROM library_entries WHERE id = ?').pluck().get(parent))
      const queue = [...order]
      const placed = (meta.order || []).map(id => (order.includes(id) ? queue.shift() : id))
      saveMeta(db, parent, { ...meta, order: [...placed, ...queue] })
    }
  })()
  res.json({ id: row.id })
}))

// Take an entry out of a race/class/background: removes its tag, and for a subrace also drops it from what the base race passes on.
// Other races/classes with the entry keep it. POST puts a dropped feature back.
function contentsRow(req, db) {
  const group = db.prepare('SELECT id, kind, meta FROM library_entries WHERE id = ?').get(req.params.id)
  const entry = db.prepare('SELECT id, kind, meta FROM library_entries WHERE id = ?').get(req.params.entryId)
  if (!group || !isGroup(group.kind) || !entry) return null
  return { group: { ...group, meta: parse(group.meta) }, entry: { ...entry, meta: parse(entry.meta) } }
}
const saveMeta = (db, id, meta) => db.prepare('UPDATE library_entries SET meta = ? WHERE id = ?').run(JSON.stringify(meta), id)

router.delete('/:id/contents/:entryId', requireAdmin, handle((req, res, db) => {
  const found = db.transaction(() => {
    const row = contentsRow(req, db)
    if (!row) return false
    const { group, entry } = row
    const without = list => (list || []).filter(t => (isObject(t) ? t.id : t) !== group.id)
    const meta = { ...entry.meta }
    if (entry.kind === 'feature') { meta.races = without(meta.races); meta.classes = without(meta.classes); meta.backgrounds = without(meta.backgrounds) }
    if (entry.kind === 'spell') meta.grants = without(meta.grants)
    saveMeta(db, entry.id, meta)
    if (group.kind === 'race' && group.meta.parent && (meta.races || []).includes(group.meta.parent)) {
      saveMeta(db, group.id, { ...group.meta, exclude: [...new Set([...(group.meta.exclude || []), entry.id])] })
    }
    return true
  })()
  if (!found) return res.status(404).json({ error: 'Entry not found' })
  res.json({ ok: true })
}))

router.post('/:id/contents/:entryId', requireAdmin, handle((req, res, db) => {
  const row = contentsRow(req, db)
  if (!row) return res.status(404).json({ error: 'Entry not found' })
  const { group, entry } = row
  saveMeta(db, group.id, { ...group.meta, exclude: (group.meta.exclude || []).filter(id => id !== entry.id) })
  res.json({ ok: true })
}))

// Deleting a race/class/background also deletes its subraces/subclasses and takes their tags off features and spells.
// Deleting an item leaves its name in the equipment of the backgrounds that give it.
// Sheets that imported an entry keep their copy.
router.delete('/:id', requireAdmin, handle((req, res, db) => {
  const id = parseInt(req.params.id)
  const found = db.transaction(() => {
    const row = db.prepare('SELECT kind, name FROM library_entries WHERE id = ?').get(id)
    if (!row) return false
    const remove = db.prepare('DELETE FROM library_entries WHERE id = ?')
    if (row.kind === 'item') {
      const update = db.prepare('UPDATE library_entries SET data = ? WHERE id = ?')
      for (const b of db.prepare("SELECT id, data FROM library_entries WHERE kind = 'background'").all()) {
        const data = parse(b.data)
        let changed = false
        for (const i of (data.items || []).flatMap(r => r.options.flat())) if (i.id === id) { i.id = null; i.name = i.name || row.name; changed = true }
        if (changed) update.run(JSON.stringify(data), b.id)
      }
    }
    if (!isGroup(row.kind)) { remove.run(id); return true }
    const gone = new Set([id])
    for (const g of db.prepare('SELECT id, meta FROM library_entries WHERE kind = ?').all(row.kind)) if (parse(g.meta).parent === id) gone.add(g.id)
    for (const g of gone) remove.run(g)
    const update = db.prepare('UPDATE library_entries SET meta = ? WHERE id = ?')
    for (const e of db.prepare("SELECT id, meta FROM library_entries WHERE kind IN ('feature', 'spell')").all()) {
      const meta = parse(e.meta)
      const next = { ...meta }
      for (const key of ['races', 'classes', 'backgrounds', 'grants']) if (Array.isArray(meta[key])) next[key] = meta[key].filter(t => !gone.has(isObject(t) ? t.id : t))
      if (JSON.stringify(next) !== JSON.stringify(meta)) update.run(JSON.stringify(next), e.id)
    }
    return true
  })()
  if (!found) return res.status(404).json({ error: 'Entry not found' })
  res.json({ ok: true })
}))

module.exports = router

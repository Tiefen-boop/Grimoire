// Backgrounds are library entries of their own (like races), made from the features tagged with them.
// Rebuilds library_entries if its CHECK doesn't allow them yet, and turns background names on features into tags (ids).
module.exports = function up(db) {
  db.transaction(() => {
    const sql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'library_entries'").pluck().get()
    if (!sql.includes("'background'")) {
      const seq = db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'library_entries'").pluck().get()
      db.exec(`
        CREATE TABLE library_entries_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          kind TEXT NOT NULL CHECK(kind IN ('feature', 'item', 'spell', 'race', 'class', 'background')),
          name TEXT NOT NULL,
          source_id INTEGER REFERENCES library_sources(id) ON DELETE SET NULL,
          meta TEXT NOT NULL DEFAULT '{}',
          data TEXT NOT NULL DEFAULT '{}'
        );
        INSERT INTO library_entries_new (id, kind, name, source_id, meta, data) SELECT id, kind, name, source_id, meta, data FROM library_entries;
        DROP TABLE library_entries;
        ALTER TABLE library_entries_new RENAME TO library_entries;
        CREATE INDEX library_entries_kind ON library_entries(kind);
      `)
      // Ids of deleted entries are never used again (sheets remember the ids they imported)
      if (seq) db.prepare("UPDATE sqlite_sequence SET seq = ? WHERE name = 'library_entries'").run(seq)
    }

    const ids = new Map(db.prepare("SELECT id, name FROM library_entries WHERE kind = 'background'").all().map(b => [b.name.toLowerCase(), b.id]))
    const insert = db.prepare("INSERT INTO library_entries (kind, name, source_id, meta, data) VALUES ('background', ?, ?, ?, ?)")
    const update = db.prepare('UPDATE library_entries SET meta = ? WHERE id = ?')
    for (const row of db.prepare("SELECT id, source_id, meta FROM library_entries WHERE kind = 'feature' ORDER BY id").all()) {
      let meta
      try { meta = JSON.parse(row.meta) } catch { continue }
      if (!Array.isArray(meta?.backgrounds) || !meta.backgrounds.some(b => typeof b === 'string')) continue
      const tags = meta.backgrounds.map(b => {
        if (typeof b !== 'string') return b
        const name = b.trim()
        if (!name) return null
        if (!ids.has(name.toLowerCase())) {
          const r = insert.run(name, row.source_id, JSON.stringify({ order: [] }), JSON.stringify({ name, description: '', items: [], coins: {} }))
          ids.set(name.toLowerCase(), Number(r.lastInsertRowid))
        }
        return ids.get(name.toLowerCase())
      }).filter(Boolean)
      update.run(JSON.stringify({ ...meta, backgrounds: [...new Set(tags)] }), row.id)
    }
  })()
}

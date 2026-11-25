// When 1, speed is auto-calculated: the highest "set base" speed effect (30 without one) plus speed bonuses.
// Existing characters start at 0 so their stored speed stays as a manual value.
module.exports = function up(db) {
  const cols = db.prepare('PRAGMA table_info(characters)').all().map(c => c.name)
  if (!cols.includes('speed_auto')) {
    db.exec('ALTER TABLE characters ADD COLUMN speed_auto INTEGER NOT NULL DEFAULT 0')
  }
}

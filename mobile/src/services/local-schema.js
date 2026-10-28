// Additive migrations run before the original initializer. Never drop readings.
export async function prepareLocalSchema(database) {
  await database.execAsync('BEGIN IMMEDIATE');
  try {
    await database.execAsync(`CREATE TABLE IF NOT EXISTS readings (
      id INTEGER PRIMARY KEY AUTOINCREMENT, server_id INTEGER UNIQUE,
      systolic INTEGER NOT NULL, diastolic INTEGER NOT NULL, heart_rate INTEGER,
      medication_used INTEGER DEFAULT 0, medication_name TEXT, symptoms TEXT,
      notes TEXT, arm TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      synced_at TEXT, client_id TEXT, deleted_at TEXT
    )`);
    const columns = await database.getAllAsync('PRAGMA table_info(readings)');
    const additions = {
      server_id: 'INTEGER', heart_rate: 'INTEGER', medication_used: 'INTEGER DEFAULT 0',
      medication_name: 'TEXT', symptoms: 'TEXT', notes: 'TEXT', arm: 'TEXT',
      created_at: 'TEXT', updated_at: 'TEXT', synced_at: 'TEXT', client_id: 'TEXT', deleted_at: 'TEXT',
    };
    for (const [name, type] of Object.entries(additions)) {
      if (!columns.some(column => column.name === name)) {
        await database.execAsync(`ALTER TABLE readings ADD COLUMN ${name} ${type}`);
      }
    }
    const now = new Date().toISOString();
    await database.runAsync('UPDATE readings SET created_at = COALESCE(created_at, ?), updated_at = COALESCE(updated_at, created_at, ?)', [now, now]);
    await database.execAsync('CREATE INDEX IF NOT EXISTS idx_readings_synced ON readings(synced_at)');
    await database.execAsync('CREATE INDEX IF NOT EXISTS idx_readings_server_id ON readings(server_id)');
    await database.execAsync('COMMIT');
  } catch (error) {
    await database.execAsync('ROLLBACK');
    throw error;
  }
}

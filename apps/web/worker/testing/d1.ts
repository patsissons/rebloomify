/**
 * Unit tests only: a D1 database backed by Node's built-in SQLite, with
 * the real migrations applied, so store functions run their actual SQL.
 * It covers the parts of the D1 API the Worker uses (`prepare`, `bind`,
 * `first`, `all`, `run`, `batch`).
 *
 * Node's modules are loaded by name at run time because the Worker's type
 * settings (rightly) know nothing about Node.
 */
interface SqliteStatement {
  all(...values: unknown[]): Record<string, unknown>[]
  run(...values: unknown[]): { changes: number | bigint }
}
interface SqliteDatabase {
  exec(sql: string): void
  prepare(sql: string): SqliteStatement
}

const load = (name: string): Promise<any> => import(/* @vite-ignore */ name)

class TestStatement {
  constructor(
    private readonly db: SqliteDatabase,
    private readonly sql: string,
    private readonly values: unknown[] = [],
  ) {}

  bind(...values: unknown[]) {
    // D1 takes `undefined` nowhere; SQLite wants null for "no value".
    return new TestStatement(
      this.db,
      this.sql,
      values.map((value) =>
        value === undefined
          ? null
          : typeof value === 'boolean'
            ? Number(value)
            : value,
      ),
    )
  }

  private rows() {
    return this.db
      .prepare(this.sql)
      .all(...this.values)
      .map((row) => ({ ...row }))
  }

  async first<T>(): Promise<T | null> {
    return (this.rows()[0] as T | undefined) ?? null
  }

  async all<T>(): Promise<{ results: T[]; success: true; meta: object }> {
    return { results: this.rows() as T[], success: true, meta: {} }
  }

  async run() {
    const result = this.db.prepare(this.sql).run(...this.values)
    return {
      results: [],
      success: true as const,
      meta: { changes: Number(result.changes) },
    }
  }

  /** How `batch` runs a statement: rows if it returns any, else a write. */
  execute() {
    return /^\s*(select|with)\b/i.test(this.sql) ? this.all() : this.run()
  }
}

/** A fresh, empty database with every migration applied. */
export async function testDatabase(): Promise<D1Database> {
  const [{ DatabaseSync }, fs, url] = await Promise.all([
    load('node:sqlite'),
    load('node:fs'),
    load('node:url'),
  ])
  const db: SqliteDatabase = new DatabaseSync(':memory:')
  const folder: string = url.fileURLToPath(
    new URL('../../migrations/', import.meta.url),
  )
  const files = (fs.readdirSync(folder) as string[])
    .filter((name) => name.endsWith('.sql'))
    .sort()
  for (const file of files) {
    db.exec(fs.readFileSync(`${folder}${file}`, 'utf8') as string)
  }

  const d1 = {
    prepare: (sql: string) => new TestStatement(db, sql),
    async batch(statements: TestStatement[]) {
      db.exec('BEGIN')
      try {
        const results = []
        for (const statement of statements) {
          results.push(await statement.execute())
        }
        db.exec('COMMIT')
        return results
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
  }
  return d1 as unknown as D1Database
}

/** Add a person, for tests that need someone to own things. */
export async function testUser(db: D1Database, name: string): Promise<string> {
  const id = `user-${name}`
  await db
    .prepare(
      `INSERT INTO users (id, sub, provider, name) VALUES (?1, ?2, 'dev', ?3)`,
    )
    .bind(id, `dev:${name}`, name)
    .run()
  return id
}

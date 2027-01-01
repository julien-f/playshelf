'use strict';

const { DatabaseSync } = require('node:sqlite');
const { DB_BUSY_TIMEOUT_MS } = require('./config'); // loads .env/default.env — must run before DB_FILE is read below

const DB_PATH = process.env.DB_FILE || ':memory:';

const db = new DatabaseSync(DB_PATH, { timeout: DB_BUSY_TIMEOUT_MS });

db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA synchronous = NORMAL');

// Ordered, append-only, applied incrementally against whatever `user_version` the database is
// already at — never drop-and-recreate, so upgrading never loses data (cache rows included).
// Version 7 is the pre-migration baseline (this repo's old wipe-on-mismatch SCHEMA_VERSION), so
// a database already at 7 treats it as already applied; new migrations start at 8. Once a
// migration has shipped, never edit it — add a new one instead, even to fix it.
// The cache tables versions 7 and 12 create, frozen with them: a new GROUPS table (lib/cache.js)
// gets its own migration (table and `<table>_expiry` index), never an entry here.
const CACHE_TABLES = Object.freeze([
  'cache_library',
  'cache_resolve',
  'cache_rating',
  'cache_meta',
  'cache_search',
  'cache_news',
  'cache_bundles',
  'cache_itad_ids',
]);

const MIGRATIONS = [
  {
    version: 7,
    up(db) {
      for (const table of CACHE_TABLES) {
        db.exec(
          `CREATE TABLE IF NOT EXISTS ${table} (key TEXT PRIMARY KEY, value TEXT NOT NULL, ts INTEGER NOT NULL, expires INTEGER)`,
        );
      }
    },
  },
  {
    // Steam-authenticated users and their server-synced preferences (lib/auth.js). `prefs` holds
    // the same opaque JSON blob the frontend used to keep in localStorage only, so the sync layer
    // above it doesn't need its own schema.
    version: 8,
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS users (
          steamid TEXT PRIMARY KEY,
          prefs TEXT NOT NULL DEFAULT '{}',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        )
      `);
      db.exec(`
        CREATE TABLE IF NOT EXISTS sessions (
          id TEXT PRIMARY KEY,
          steamid TEXT NOT NULL,
          expires_at INTEGER NOT NULL
        )
      `);
    },
  },
  {
    // Splits users' single `prefs` JSON blob (version 8) into one row per key, each with its own
    // `updated_at` — needed so the frontend (prefs.ts/authStore.ts) can merge a device's local
    // prefs against the server's by last-write-wins per key, rather than only ever comparing "do
    // both sides have anything at all" once at first sign-in. `users.prefs` is left in place
    // (migrations only add, never drop — see this file's own comment above) but unused from here
    // on; any data already in it is copied forward below rather than silently orphaned. A key's
    // `updated_at` copied this way is the user row's own `updated_at`, since version 8 never
    // tracked per-key write times — real per-key times only start accumulating from this point on.
    version: 9,
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS user_prefs (
          steamid TEXT NOT NULL,
          key TEXT NOT NULL,
          value TEXT NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (steamid, key)
        )
      `);
      const insert = db.prepare(
        'INSERT OR IGNORE INTO user_prefs (steamid, key, value, updated_at) VALUES (?, ?, ?, ?)',
      );
      for (const { steamid, prefs, updated_at } of db.prepare('SELECT steamid, prefs, updated_at FROM users').all()) {
        let parsed;
        try {
          parsed = JSON.parse(prefs);
        } catch {
          continue;
        }
        if (!parsed || typeof parsed !== 'object') continue;
        for (const [key, value] of Object.entries(parsed)) insert.run(steamid, key, JSON.stringify(value), updated_at);
      }
    },
  },
  {
    // Outbound status counts per UTC day (lib/metrics.js), kept across restarts.
    version: 10,
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS metrics_daily (
          day TEXT NOT NULL,
          grp TEXT NOT NULL,
          label TEXT NOT NULL,
          status TEXT NOT NULL,
          count INTEGER NOT NULL,
          PRIMARY KEY (day, grp, label, status)
        )
      `);
    },
  },
  {
    // sessions.id now holds a SHA-256 of the cookie's id (lib/auth.js): rows keyed by the raw id
    // could never match again, and a db.sqlite copy would still hold them as live sessions.
    version: 11,
    up(db) {
      db.exec('DELETE FROM sessions');
    },
  },
  {
    // Lets the hourly sweep (lib/cache.js `evictSql`) find expired rows without a full scan.
    version: 12,
    up(db) {
      for (const table of CACHE_TABLES) db.exec(`CREATE INDEX IF NOT EXISTS ${table}_expiry ON ${table} (expires, ts)`);
    },
  },
  {
    // Fills each store page's `appdetails:` row (lib/steam.js's trimAppDetails) from its `meta:` row, keeping its write
    // time and expiry. The trim is frozen here as it was then.
    version: 13,
    up(db) {
      const pick = (o, keys) =>
        o && typeof o === 'object' && !Array.isArray(o)
          ? Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]))
          : o;
      const pickEach = (list, keys, max = list?.length) =>
        Array.isArray(list) ? list.slice(0, max).map((item) => pick(item, keys)) : list;
      const trim = (raw) => {
        if (!raw) return raw;
        const fields = pick(raw, [
          ...['name', 'type', 'developers', 'publishers', 'short_description', 'capsule_imagev5', 'capsule_image'],
          ...['header_image', 'dlc', 'website', 'platforms', 'supported_languages', 'is_free'],
          ...[
            'genres',
            'categories',
            'release_date',
            'metacritic',
            'screenshots',
            'movies',
            'fullgame',
            'achievements',
          ],
          'price_overview',
        ]);
        return {
          ...fields,
          ...('genres' in fields && { genres: pickEach(fields.genres, ['description']) }),
          ...('categories' in fields && { categories: pickEach(fields.categories, ['description']) }),
          ...('release_date' in fields && { release_date: pick(fields.release_date, ['date', 'coming_soon']) }),
          ...('metacritic' in fields && { metacritic: pick(fields.metacritic, ['score', 'url']) }),
          ...('screenshots' in fields && {
            screenshots: pickEach(fields.screenshots, ['id', 'path_thumbnail', 'path_full'], 10),
          }),
          ...('movies' in fields && { movies: pickEach(fields.movies, ['id', 'name', 'thumbnail', 'hls_h264'], 5) }),
          ...('fullgame' in fields && { fullgame: pick(fields.fullgame, ['appid', 'name']) }),
          ...('achievements' in fields && { achievements: pick(fields.achievements, ['total']) }),
          ...('price_overview' in fields && { price_overview: pick(fields.price_overview, ['initial']) }),
        };
      };
      const insert = db.prepare('INSERT OR IGNORE INTO cache_meta (key, value, ts, expires) VALUES (?, ?, ?, ?)');
      const rows = db.prepare("SELECT key, value, ts, expires FROM cache_meta WHERE key >= 'meta:' AND key < 'meta;'");
      // Streamed: one page in memory at a time.
      for (const { key, value, ts, expires } of rows.iterate()) {
        const raw = JSON.parse(value);
        // Not a page the live code would cache: no trimmed row, so its next read refetches.
        if (raw && typeof raw !== 'object') continue;
        insert.run(`appdetails:${key.slice('meta:'.length)}`, JSON.stringify(trim(raw)), ts, expires);
      }
    },
  },
  {
    // Arrival dates observed by the server (lib/arrivals.js) replace each browser's own record: its synced rows go,
    // the viewer's seen times (`arrivals-seen:`) stay.
    version: 14,
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS arrival_sources (
          source TEXT PRIMARY KEY,
          first_day TEXT NOT NULL,
          last_at INTEGER NOT NULL,
          viewed_at INTEGER NOT NULL,
          empty_at INTEGER
        )
      `);
      // Days are UTC 'YYYY-MM-DD'; arrived_day NULL: in the source's first observation (its baseline).
      db.exec(`
        CREATE TABLE IF NOT EXISTS arrivals (
          source TEXT NOT NULL,
          item TEXT NOT NULL,
          arrived_day TEXT,
          after_day TEXT,
          left_at INTEGER,
          PRIMARY KEY (source, item)
        )
      `);
      db.exec("DELETE FROM user_prefs WHERE key LIKE 'arrivals:%'");
    },
  },
  {
    // Outbound latency per UTC day (lib/metrics.js), one count per bucket, beside version 10's statuses.
    version: 15,
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS metrics_daily_latency (
          day TEXT NOT NULL,
          grp TEXT NOT NULL,
          label TEXT NOT NULL,
          bucket TEXT NOT NULL,
          count INTEGER NOT NULL,
          PRIMARY KEY (day, grp, label, bucket)
        )
      `);
    },
  },
  {
    // getOwnedGames now asks for the games Steam hides by default. Cached libraries lack them, so they go; sources
    // already observed are marked, for lib/arrivals.js not to date those games as arriving at the next fetch.
    version: 16,
    up(db) {
      db.exec('ALTER TABLE arrival_sources ADD COLUMN hidden_unseen INTEGER NOT NULL DEFAULT 0');
      db.exec("UPDATE arrival_sources SET hidden_unseen = 1 WHERE source LIKE 'owned:%'");
      db.exec("DELETE FROM cache_library WHERE key LIKE 'games:%'");
    },
  },
];

// Runs `fn` in one transaction on `db`, rolled back if it throws.
function transaction(db, fn) {
  db.exec('BEGIN');
  try {
    fn();
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function migrate(db, migrations) {
  const { user_version: current } = db.prepare('PRAGMA user_version').get();
  const pending = migrations.filter((m) => m.version > current).sort((a, b) => a.version - b.version);
  for (const m of pending) {
    transaction(db, () => {
      m.up(db);
      db.exec(`PRAGMA user_version = ${m.version}`);
    });
  }
}

migrate(db, MIGRATIONS);

// SQLite's synchronous time since the last `takeSqliteTime`: its waits (a cold disk, a lock, a checkpoint) hold the
// event loop without using CPU, so lib/metrics.js names them when the loop blocks. SQL holds placeholders, never values.
const noSqliteTime = () => ({ ms: 0, calls: 0, slowestMs: 0, slowestSql: '' });
let sqliteTime = noSqliteTime();
function takeSqliteTime() {
  const taken = sqliteTime;
  sqliteTime = noSqliteTime();
  return taken;
}

function timed(target, method, sqlOf) {
  const run = target[method].bind(target);
  target[method] = (...args) => {
    const start = performance.now();
    try {
      return run(...args);
    } finally {
      const ms = performance.now() - start;
      sqliteTime.ms += ms;
      sqliteTime.calls++;
      if (ms > sqliteTime.slowestMs) {
        sqliteTime.slowestMs = ms;
        sqliteTime.slowestSql = sqlOf(args);
      }
    }
  };
}
timed(db, 'exec', ([sql]) => sql);
const prepare = db.prepare.bind(db);
db.prepare = (sql) => {
  const statement = prepare(sql);
  for (const method of ['get', 'all', 'run']) timed(statement, method, () => sql);
  return statement;
};

const SLOW_SWEEP_MS = 1000; // lib/metrics.js ALERT.loopDelayMs

// Runs an expiry sweep, warning when it blocked the event loop long enough to alert.
function sweep(tag, run) {
  const start = performance.now();
  run();
  const ms = Math.round(performance.now() - start);
  if (ms >= SLOW_SWEEP_MS) console.warn(`[${tag}] expiry sweep blocked the event loop for ${ms} ms`);
}

module.exports = { db, DB_PATH, migrate, MIGRATIONS, CACHE_TABLES, sweep, takeSqliteTime, transaction };

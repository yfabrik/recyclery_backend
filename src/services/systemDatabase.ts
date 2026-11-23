import type {
  SystemDatabaseDialect,
  SystemDatabaseDto,
} from "@recyclerie/api/responses/system";
import { QueryTypes, type Sequelize } from "sequelize";
import logger from "./logger.js";

type DatabaseConnection = Pick<
  Sequelize,
  "getDialect" | "databaseVersion" | "query"
>;

type DatabaseSize = Pick<SystemDatabaseDto, "usedBytes" | "diskBytes">;

/**
 * Keep the leading version number: MariaDB reports `11.4.13-MariaDB-ubu2404`,
 * SQLite reports `3.44.2` and is left alone.
 */
export const cleanDatabaseVersion = (raw: string): string => {
  const trimmed = raw.trim();
  return /^\d+(?:\.\d+)*/.exec(trimmed)?.[0] ?? trimmed;
};

/**
 * Size of the current schema, from table statistics (estimates). Used is data
 * plus indexes, on disk adds the free space kept in the tablespaces.
 * Runs as is in the `mariadb` client, connected to the app's database.
 */
export const MARIADB_SIZE_SQL = `SELECT
  COALESCE(SUM(data_length + index_length), 0) AS used_bytes,
  COALESCE(SUM(data_length + index_length + data_free), 0) AS disk_bytes
FROM information_schema.tables
WHERE table_schema = DATABASE()`;

/** Size of the database file: used is the pages in use, on disk all pages. */
export const SQLITE_SIZE_SQL = `SELECT
  (page_count - freelist_count) * page_size AS used_bytes,
  page_count * page_size AS disk_bytes
FROM pragma_page_count(), pragma_freelist_count(), pragma_page_size()`;

/** The size query of each dialect the API runs on. */
export const SIZE_SQL = {
  mariadb: MARIADB_SIZE_SQL,
  sqlite: SQLITE_SIZE_SQL,
} satisfies Record<SystemDatabaseDialect, string>;

// `satisfies` allows no other keys, so the keys of `SIZE_SQL` are exactly the dialects.
const isSystemDatabaseDialect = (
  dialect: string,
): dialect is SystemDatabaseDialect => Object.hasOwn(SIZE_SQL, dialect);

/** What both size queries return, before the driver's types are checked. */
type SizeRow = { used_bytes: unknown; disk_bytes: unknown };

/** MariaDB sums come back as DECIMAL, which a driver may hand over as a string. */
const toByteCount = (value: unknown): number => {
  const bytes = Number(value);
  if (value === null || !Number.isSafeInteger(bytes) || bytes < 0) {
    throw new Error(`Not a byte count: ${String(value)}`);
  }
  return bytes;
};

const readDatabaseSize = async (
  sequelize: DatabaseConnection,
  dialect: SystemDatabaseDialect,
): Promise<DatabaseSize> => {
  const row = await sequelize.query<SizeRow>(SIZE_SQL[dialect], {
    type: QueryTypes.SELECT,
    plain: true,
  });
  return {
    usedBytes: toByteCount(row?.used_bytes),
    diskBytes: toByteCount(row?.disk_bytes),
  };
};

/**
 * The database the API is connected to: its engine, server version and size.
 * The size is optional: if it can't be read, it's logged and both sizes are
 * `null`. Failing to read the engine or version throws.
 */
export const readSystemDatabase = async (
  sequelize: DatabaseConnection,
): Promise<SystemDatabaseDto> => {
  const dialect = sequelize.getDialect();
  if (!isSystemDatabaseDialect(dialect)) {
    throw new Error(`Unsupported database dialect: ${dialect}`);
  }
  const version = cleanDatabaseVersion(await sequelize.databaseVersion());
  if (!version) throw new Error("Database version is empty");

  const size = await readDatabaseSize(sequelize, dialect).catch(
    (error: unknown): DatabaseSize => {
      // Winston appends an Error's message and stack to the log line.
      logger.error(`Could not read the ${dialect} database size:`, error);
      return { usedBytes: null, diskBytes: null };
    },
  );
  return { dialect, version, ...size };
};

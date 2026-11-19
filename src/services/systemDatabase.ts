import type {
  SystemDatabaseDialect,
  SystemDatabaseDto,
} from "@recyclerie/api/responses/system";
import type { Sequelize } from "sequelize";

type DatabaseConnection = Pick<Sequelize, "getDialect" | "databaseVersion">;

const isSystemDatabaseDialect = (
  dialect: string,
): dialect is SystemDatabaseDialect =>
  dialect === "mariadb" || dialect === "sqlite";

/**
 * Keep the leading version number: MariaDB reports `11.4.13-MariaDB-ubu2404`,
 * SQLite reports `3.44.2` and is left alone.
 */
export const cleanDatabaseVersion = (raw: string): string => {
  const trimmed = raw.trim();
  return /^\d+(?:\.\d+)*/.exec(trimmed)?.[0] ?? trimmed;
};

/** The database the API is connected to: its engine and server version. */
export const readSystemDatabase = async (
  sequelize: DatabaseConnection,
): Promise<SystemDatabaseDto> => {
  const dialect = sequelize.getDialect();
  if (!isSystemDatabaseDialect(dialect)) {
    throw new Error(`Unsupported database dialect: ${dialect}`);
  }
  const version = cleanDatabaseVersion(await sequelize.databaseVersion());
  if (!version) throw new Error("Database version is empty");
  return { dialect, version };
};

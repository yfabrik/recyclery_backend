import { createRequire } from "module";
import { Sequelize } from "sequelize";

const require = createRequire(import.meta.url);
const sqliteMigration = require("../../src/current_migrations/20261202100000-one-open-cash-session-per-user.cjs");
const mariadbMigration = require("../../src/future_migrations/20261202100000-one-open-cash-session-per-user.cjs");

/*
 * A User has at most one open Cash session. Production is SQLite (partial
 * unique index), the MariaDB chain has no partial index (generated column
 * that is the user's id while the session is open, NULL once closed).
 */

const INDEX = "cash_sessions_one_open_per_user";

const createCashSessionsAsMigrated = (sequelize) =>
  sequelize.query(`
    CREATE TABLE CashSessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'open'
    )
  `);

const insertSession = (sequelize, userId, status) =>
  sequelize.query("INSERT INTO CashSessions (user_id, status) VALUES (?, ?)", {
    replacements: [userId, status],
  });

describe("one open Cash session per User (SQLite, current_migrations)", () => {
  /** @type {import('sequelize').Sequelize} */
  let sequelize;
  let queryInterface;

  beforeEach(async () => {
    sequelize = new Sequelize({
      dialect: "sqlite",
      storage: ":memory:",
      logging: false,
      pool: { max: 1, min: 0 },
    });
    queryInterface = sequelize.getQueryInterface();
    await createCashSessionsAsMigrated(sequelize);
  });

  afterEach(async () => {
    await sequelize.close();
  });

  it("refuses a second open session for the same user once it has run", async () => {
    await migration_up();
    await insertSession(sequelize, 1, "open");

    await expect(insertSession(sequelize, 1, "open")).rejects.toMatchObject({
      name: "SequelizeUniqueConstraintError",
    });
  });

  it("still allows many closed sessions, and one open session per different user", async () => {
    await migration_up();
    await insertSession(sequelize, 1, "close");
    await insertSession(sequelize, 1, "close");
    await insertSession(sequelize, 1, "open");
    await insertSession(sequelize, 2, "open");

    const [rows] = await sequelize.query("SELECT COUNT(*) AS c FROM CashSessions");
    expect(rows[0].c).toBe(4);
  });

  it("does not accept a second open session before it has run (the bug)", async () => {
    await insertSession(sequelize, 1, "open");
    await expect(insertSession(sequelize, 1, "open")).resolves.toBeDefined();
  });

  it("refuses to run while a user holds two open sessions, and names them", async () => {
    await insertSession(sequelize, 7, "open");
    await insertSession(sequelize, 7, "open");
    await insertSession(sequelize, 8, "open");

    await expect(migration_up()).rejects.toThrow(/user 7/);
    await expect(migration_up()).rejects.toThrow(/listDuplicateOpenCashSessions/);
    const indexes = await queryInterface.showIndex("CashSessions");
    expect(indexes.map((index) => index.name)).not.toContain(INDEX);
  });

  it("can run twice", async () => {
    await migration_up();
    await migration_up();

    const indexes = await queryInterface.showIndex("CashSessions");
    expect(indexes.filter((index) => index.name === INDEX)).toHaveLength(1);
  });

  it("down drops the index again", async () => {
    await migration_up();
    await sqliteMigration.down(queryInterface, Sequelize);

    await insertSession(sequelize, 1, "open");
    await expect(insertSession(sequelize, 1, "open")).resolves.toBeDefined();
  });

  const migration_up = () => sqliteMigration.up(queryInterface, Sequelize);
});

describe("one open Cash session per User (MariaDB, future_migrations)", () => {
  /** Records the SQL a migration sends; the unit suite has no MariaDB. */
  const recorder = (dialect, duplicateRows = []) => {
    const statements = [];
    const sequelize = {
      getDialect: () => dialect,
      query: async (sql) => {
        statements.push(sql.replace(/\s+/g, " ").trim());
        return /GROUP BY/i.test(sql) ? duplicateRows : [];
      },
    };
    return { statements, queryInterface: { sequelize } };
  };

  it("adds a stored column that is the user while open, and a unique index on it", async () => {
    const { statements, queryInterface } = recorder("mariadb");

    await mariadbMigration.up(queryInterface, Sequelize);

    const ddl = statements.join(" ; ");
    expect(ddl).toMatch(/ALTER TABLE CashSessions ADD COLUMN (IF NOT EXISTS )?open_user_id/i);
    expect(ddl).toMatch(/IF\(status = 'open', user_id, NULL\)/i);
    expect(ddl).toMatch(/UNIQUE INDEX (IF NOT EXISTS )?cash_sessions_one_open_per_user ON CashSessions \(open_user_id\)/i);
  });

  it("refuses to run while a user holds two open sessions, adding nothing", async () => {
    const { statements, queryInterface } = recorder("mariadb", [
      { user_id: 7, ids: "3,9" },
    ]);

    await expect(mariadbMigration.up(queryInterface, Sequelize)).rejects.toThrow(/user 7/);
    expect(statements.some((sql) => /ALTER TABLE/i.test(sql))).toBe(false);
  });

  it("does nothing on SQLite, where current_migrations already did it", async () => {
    const { statements, queryInterface } = recorder("sqlite");

    await mariadbMigration.up(queryInterface, Sequelize);

    expect(statements).toEqual([]);
  });

  it("down drops the index, then the column", async () => {
    const { statements, queryInterface } = recorder("mariadb");

    await mariadbMigration.down(queryInterface, Sequelize);

    expect(statements.join(" ; ")).toMatch(/DROP INDEX (IF EXISTS )?cash_sessions_one_open_per_user.*DROP COLUMN (IF EXISTS )?open_user_id/i);
  });
});

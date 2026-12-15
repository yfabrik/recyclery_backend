import { createRequire } from "module";
import { Sequelize } from "sequelize";

const require = createRequire(import.meta.url);
const NAME = "20261209120000-link-labeled-items-to-arrivals.cjs";
const sqliteMigration = require(`../../src/current_migrations/${NAME}`);
const mariadbMigration = require(`../../src/future_migrations/${NAME}`);

/*
 * Labeled items get a nullable arrival_id, a foreign key to Arrivals with
 * ON DELETE RESTRICT (docs/adr/0002). Both chains share one helper.
 */

const createTablesAsMigrated = async (sequelize) => {
  await sequelize.query("PRAGMA foreign_keys = ON");
  await sequelize.query(
    "CREATE TABLE Arrivals (id INTEGER PRIMARY KEY AUTOINCREMENT, weight DECIMAL(10,2) NOT NULL)",
  );
  await sequelize.query(`
    CREATE TABLE LabeledItems (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      price DECIMAL(10,2) NOT NULL,
      created_by INTEGER REFERENCES Arrivals (id) ON DELETE SET NULL
    )
  `);
};

const columnsOf = async (queryInterface) =>
  Object.keys(await queryInterface.describeTable("LabeledItems"));

for (const [chain, migration] of [
  ["current_migrations", sqliteMigration],
  ["future_migrations", mariadbMigration],
]) {
  describe(`LabeledItems.arrival_id on SQLite (${chain})`, () => {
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
      await createTablesAsMigrated(sequelize);
    });

    afterEach(async () => {
      await sequelize.close();
    });

    const up = () => migration.up(queryInterface, Sequelize);
    const down = () => migration.down(queryInterface, Sequelize);

    it("gives existing items a null arrival_id", async () => {
      await sequelize.query("INSERT INTO LabeledItems (price) VALUES (1), (2)");
      await up();

      const [rows] = await sequelize.query("SELECT arrival_id FROM LabeledItems");
      expect(rows).toEqual([{ arrival_id: null }, { arrival_id: null }]);
    });

    it("refuses to delete an Arrival an item points to", async () => {
      await up();
      await sequelize.query("INSERT INTO Arrivals (weight) VALUES (12.5)");
      await sequelize.query("INSERT INTO LabeledItems (price, arrival_id) VALUES (1, 1)");

      await expect(sequelize.query("DELETE FROM Arrivals WHERE id = 1")).rejects.toMatchObject({
        name: "SequelizeForeignKeyConstraintError",
      });
    });

    it("indexes arrival_id", async () => {
      await up();
      const indexes = await queryInterface.showIndex("LabeledItems");
      expect(indexes.map((index) => index.name)).toContain("labeled_items_arrival_id");
    });

    it("can run twice", async () => {
      await up();
      await up();
      expect((await columnsOf(queryInterface)).filter((c) => c === "arrival_id")).toHaveLength(1);
    });

    it("down drops the column and keeps the rows and their other foreign keys", async () => {
      await up();
      await sequelize.query("INSERT INTO LabeledItems (price) VALUES (3)");
      await down();

      expect(await columnsOf(queryInterface)).toEqual(["id", "price", "created_by"]);
      const [[table]] = await sequelize.query(
        "SELECT sql FROM sqlite_master WHERE name = 'LabeledItems'",
      );
      expect(table.sql).toMatch(/ON DELETE SET NULL/);
      const [rows] = await sequelize.query("SELECT price FROM LabeledItems");
      expect(rows).toHaveLength(1);
    });
  });
}

describe("LabeledItems.arrival_id on MariaDB (future_migrations)", () => {
  /** Records the calls a migration makes; the unit suite has no MariaDB. */
  const recorder = (columns) => {
    const calls = [];
    const record =
      (name) =>
      async (...args) => {
        calls.push([name, ...args]);
      };
    const queryInterface = {
      sequelize: { getDialect: () => "mariadb" },
      describeTable: async () => Object.fromEntries(columns.map((c) => [c, {}])),
      addColumn: record("addColumn"),
      addConstraint: record("addConstraint"),
      addIndex: record("addIndex"),
      removeConstraint: record("removeConstraint"),
      removeIndex: record("removeIndex"),
      removeColumn: record("removeColumn"),
    };
    return { calls, queryInterface };
  };

  it("adds an unsigned nullable column, a RESTRICT foreign key and an index", async () => {
    const { calls, queryInterface } = recorder(["id"]);
    await mariadbMigration.up(queryInterface, Sequelize);

    expect(calls.map(([name]) => name)).toEqual(["addColumn", "addIndex", "addConstraint"]);
    const [, , column, attributes] = calls[0];
    expect(column).toBe("arrival_id");
    expect(attributes.allowNull).toBe(true);
    expect(attributes.type.options?.unsigned ?? attributes.type._unsigned).toBe(true);
    expect(calls[2][2]).toMatchObject({
      type: "foreign key",
      fields: ["arrival_id"],
      references: { table: "Arrivals", field: "id" },
      onDelete: "RESTRICT",
    });
  });

  it("does nothing when the column already exists", async () => {
    const { calls, queryInterface } = recorder(["id", "arrival_id"]);
    await mariadbMigration.up(queryInterface, Sequelize);
    expect(calls).toEqual([]);
  });

  it("down drops the foreign key, the index, then the column", async () => {
    const { calls, queryInterface } = recorder(["id", "arrival_id"]);
    await mariadbMigration.down(queryInterface, Sequelize);
    expect(calls.map(([name]) => name)).toEqual(["removeConstraint", "removeIndex", "removeColumn"]);
  });
});

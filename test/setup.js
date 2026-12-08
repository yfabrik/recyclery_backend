const originalWarn = console.warn;
let db;

/**
 * sync({ force: true }) drops every table, so refuse to run it against
 * anything but the in-memory SQLite database of the "test" config
 * (a shell with NODE_ENV=development or production would otherwise
 * point it at a real database).
 * @param {import("sequelize").Sequelize} sequelize
 */
function assertInMemoryTestDb(sequelize) {
  const dialect = sequelize.getDialect();
  const storage = sequelize.options.storage;
  if (dialect !== "sqlite" || storage !== ":memory:") {
    throw new Error(
      `Refusing to reset the database: tests must use in-memory SQLite, got dialect "${dialect}" storage "${storage ?? "-"}" (NODE_ENV=${process.env.NODE_ENV}).`,
    );
  }
}

beforeAll(async () => {
  console.warn = (...args) => {
    const message = args.map((arg) => String(arg ?? "")).join(" ");
    if (
      message.includes(
        "SQLite does not support 'INTEGER' with UNSIGNED or ZEROFILL",
      )
    )
      return;
    if (message.includes("(sequelize) Warning")) return;
    originalWarn(...args);
  };

  db = (await import("../src/models/index")).default;
  assertInMemoryTestDb(db.sequelize);
  await db.sequelize.sync({ force: true });
});

afterAll(async () => {
  console.warn = originalWarn;
  await db.sequelize.close();
});

"use strict";

/**
 * A User has at most one open Cash session, enforced by the database.
 *
 * MariaDB has no partial unique index, so a stored generated column is 1 while
 * the session is open and NULL once it is closed; a unique index on
 * (user_id, that column) refuses a second open session for the same User
 * (NULLs never collide, so closed sessions are unlimited). The column must not
 * read user_id: MariaDB refuses that (error 1901) because its foreign key is
 * ON UPDATE CASCADE. The model declares nothing for it: inserts leave it to
 * the database.
 *
 * Refuses to run while a User still holds several open sessions, and names
 * them (see src/scripts/listDuplicateOpenCashSessions.ts).
 *
 * SQLite does it with a partial index in current_migrations/20261202100000;
 * this one does nothing there.
 *
 * @type {import('sequelize-cli').Migration}
 */

const TABLE = "CashSessions";
const COLUMN = "open_marker";
const INDEX = "cash_sessions_one_open_per_user";

module.exports = {
  async up(queryInterface, Sequelize) {
    const { sequelize } = queryInterface;
    if (sequelize.getDialect() === "sqlite") return;

    const duplicates = await sequelize.query(
      `SELECT user_id, GROUP_CONCAT(id) AS ids
       FROM ${TABLE}
       WHERE status = 'open'
       GROUP BY user_id
       HAVING COUNT(*) > 1`,
      { type: Sequelize.QueryTypes.SELECT },
    );
    if (duplicates.length > 0) {
      const lines = duplicates
        .map((row) => `user ${row.user_id}: sessions ${row.ids}`)
        .join("; ");
      throw new Error(
        `Cannot enforce one open Cash session per User, these Users hold several: ${lines}. ` +
          "Close the extra ones by hand first (npx tsx src/scripts/listDuplicateOpenCashSessions.ts lists them).",
      );
    }

    await sequelize.query(
      `ALTER TABLE ${TABLE} ADD COLUMN IF NOT EXISTS ${COLUMN} TINYINT UNSIGNED
         AS (IF(status = 'open', 1, NULL)) STORED`,
    );
    await sequelize.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS ${INDEX} ON ${TABLE} (user_id, ${COLUMN})`,
    );
  },

  async down(queryInterface) {
    const { sequelize } = queryInterface;
    if (sequelize.getDialect() === "sqlite") return;

    await sequelize.query(`ALTER TABLE ${TABLE} DROP INDEX IF EXISTS ${INDEX}`);
    await sequelize.query(`ALTER TABLE ${TABLE} DROP COLUMN IF EXISTS ${COLUMN}`);
  },
};

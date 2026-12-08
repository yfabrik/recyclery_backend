"use strict";

/**
 * A User has at most one open Cash session, enforced by the database.
 *
 * `openCashSession` checked first and then inserted, so a double click sent two
 * requests that both passed the check and opened two sessions. A partial unique
 * index on the open ones closes the gap: closed sessions are unlimited.
 *
 * Refuses to run while a User still holds several open sessions, and names
 * them: closing a Cash session settles its cash, so a person decides which one
 * stays (see src/scripts/listDuplicateOpenCashSessions.ts).
 *
 * MariaDB has no partial index: future_migrations/20261202100000 does the same
 * with a generated column.
 *
 * @type {import('sequelize-cli').Migration}
 */

const TABLE = "CashSessions";
const INDEX = "cash_sessions_one_open_per_user";

module.exports = {
  async up(queryInterface, Sequelize) {
    const { sequelize } = queryInterface;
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
      `CREATE UNIQUE INDEX IF NOT EXISTS ${INDEX} ON ${TABLE} (user_id) WHERE status = 'open'`,
    );
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`DROP INDEX IF EXISTS ${INDEX}`);
  },
};

"use strict";

/**
 * Shared by the `link-labeled-items-to-arrivals` migration of both chains
 * (current_migrations = SQLite, future_migrations = MariaDB). Lives outside the
 * migrations folders because sequelize-cli runs every file found there.
 *
 * Adds a nullable `LabeledItems.arrival_id`, a foreign key to Arrivals with
 * ON DELETE RESTRICT, and an index on it. Existing items get null: only
 * labelling an Arrival as a whole sets it.
 * Rationale: docs/adr/0002-optional-arrival-link-on-labeled-items.md
 */

const TABLE = "LabeledItems";
const COLUMN = "arrival_id";
const INDEX = "labeled_items_arrival_id";
const CONSTRAINT = "labeled_items_arrival_id_fk";

const hasColumn = async (queryInterface) =>
  COLUMN in (await queryInterface.describeTable(TABLE));

/**
 * @param {import('sequelize').QueryInterface} queryInterface
 * @param {typeof import('sequelize')} Sequelize
 */
async function up(queryInterface, Sequelize) {
  if (await hasColumn(queryInterface)) return;

  if (queryInterface.sequelize.getDialect() === "sqlite") {
    // A plain ALTER TABLE ADD with an inline REFERENCES: addConstraint would
    // rebuild the table (see 20260722190000-fix-sqlite-multi-fk-actions).
    await queryInterface.addColumn(TABLE, COLUMN, {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: { model: "Arrivals", key: "id" },
      onDelete: "RESTRICT",
      onUpdate: "CASCADE",
    });
    await queryInterface.addIndex(TABLE, [COLUMN], { name: INDEX });
    return;
  }

  // MariaDB ignores an inline REFERENCES, so the foreign key is its own step.
  await queryInterface.addColumn(TABLE, COLUMN, {
    type: Sequelize.INTEGER.UNSIGNED,
    allowNull: true,
  });
  await queryInterface.addIndex(TABLE, [COLUMN], { name: INDEX });
  await queryInterface.addConstraint(TABLE, {
    type: "foreign key",
    name: CONSTRAINT,
    fields: [COLUMN],
    references: { table: "Arrivals", field: "id" },
    onDelete: "RESTRICT",
    onUpdate: "CASCADE",
  });
}

/** @param {import('sequelize').QueryInterface} queryInterface */
async function down(queryInterface) {
  if (!(await hasColumn(queryInterface))) return;

  if (queryInterface.sequelize.getDialect() === "sqlite") {
    // removeColumn would rebuild the table and lose the ON DELETE actions of
    // its other foreign keys; SQLite drops a column-level REFERENCES in place.
    await queryInterface.removeIndex(TABLE, INDEX);
    await queryInterface.sequelize.query(`ALTER TABLE \`${TABLE}\` DROP COLUMN \`${COLUMN}\``);
    return;
  }

  await queryInterface.removeConstraint(TABLE, CONSTRAINT);
  await queryInterface.removeIndex(TABLE, INDEX);
  await queryInterface.removeColumn(TABLE, COLUMN);
}

module.exports = { up, down };

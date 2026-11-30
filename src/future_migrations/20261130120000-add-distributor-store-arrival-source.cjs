"use strict";

/**
 * Add the `distributor_store` arrival source ("Magasin Distributeur").
 *
 * MariaDB/MySQL enforce the ENUM, so the column has to list the new value.
 * SQLite stores it as plain TEXT: nothing to change, and changeColumn would
 * rebuild the table (see 20260722180000-align-model-nullability-indexes).
 *
 * Mirrors current_migrations/20261130120000-add-distributor-store-arrival-source.cjs.
 *
 * @type {import('sequelize-cli').Migration}
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    if (queryInterface.sequelize.getDialect() === "sqlite") return;

    await queryInterface.changeColumn("Arrivals", "source_type", {
      type: Sequelize.ENUM(
        "point",
        "apport",
        "house_clearance",
        "distributor_store",
      ),
      allowNull: false,
    });
  },

  async down() {
    // Irreversible: dropping the value would lose the source of those arrivals.
  },
};

"use strict";

/**
 * Link Labeled items to the Arrival they were labelled from: a nullable
 * `LabeledItems.arrival_id`, foreign key to Arrivals, ON DELETE RESTRICT.
 * Same file in current_migrations (SQLite) and future_migrations (MariaDB);
 * the work is in src/migration_helpers/labeledItemArrivalLink.cjs.
 *
 * Rationale: docs/adr/0002-optional-arrival-link-on-labeled-items.md
 *
 * @type {import('sequelize-cli').Migration}
 */
module.exports = require("../migration_helpers/labeledItemArrivalLink.cjs");

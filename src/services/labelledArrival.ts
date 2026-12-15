import { literal, type Transaction } from "sequelize";
import db from "../models/index.js";
import type Arrival from "../models/arrival.js";
import type User from "../models/user.js";

const { LabeledItem } = db;

/** A Labelled arrival has at least one Labeled item linked to it. */
export const isLabelledArrival = (labeledItemCount: number) =>
  labeledItemCount > 0;

/** The User who recorded the Arrival owns it. */
export const isArrivalOwner = (
  arrival: Pick<Arrival, "processed_by">,
  user: Pick<User, "id">,
) => arrival.processed_by === user.id;

/** How many Labeled items are linked to one Arrival. */
export const countLabeledItems = (
  arrivalId: Arrival["id"],
  transaction: Transaction | null = null,
): Promise<number> =>
  LabeledItem.count({ where: { arrival_id: arrivalId }, transaction });

/**
 * The same count as a list-query attribute, so a list of Arrivals is counted
 * in its own query, not with one query per row.
 */
export const labeledItemCountAttribute = literal(
  "(SELECT COUNT(*) FROM `LabeledItems` WHERE `LabeledItems`.`arrival_id` = `Arrival`.`id`)",
);

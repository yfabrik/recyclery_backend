import createHttpError from "http-errors";
import type Arrival from "../models/arrival.js";
import type User from "../models/user.js";
import { assertNever } from "../utils/assertNever.js";
import { isArrivalOwner, isLabelledArrival } from "./labelledArrival.js";

/** How long after its creation the User who recorded an Arrival may delete it. */
export const ARRIVAL_DELETE_WINDOW_MS = 30 * 60 * 1000;

export type ArrivalDeleteRefusal = "labelled" | "not_owner" | "too_late";

/**
 * Why `user` cannot delete `arrival` at `now`, or null if they can.
 * A Labelled arrival is reported first: its message is the one that tells the
 * User what to do. `deleteArrival` refuses with it and `GET /arrivals` derives
 * `is_deletable` from it, so both always agree.
 */
export const arrivalDeleteRefusal = (
  arrival: Pick<Arrival, "processed_by" | "createdAt">,
  user: Pick<User, "id">,
  labeledItemCount: number,
  now: Date,
): ArrivalDeleteRefusal | null => {
  if (isLabelledArrival(labeledItemCount)) return "labelled";
  if (!isArrivalOwner(arrival, user)) return "not_owner";
  if (arrival.createdAt.getTime() + ARRIVAL_DELETE_WINDOW_MS < now.getTime()) {
    return "too_late";
  }
  return null;
};

const LABELLED_ARRIVAL_DELETE_MESSAGE =
  "Arrivage étiqueté : supprimez d'abord ses articles";

export const arrivalDeleteRefusalError = (refusal: ArrivalDeleteRefusal) => {
  switch (refusal) {
    case "labelled":
      return new createHttpError.Conflict(LABELLED_ARRIVAL_DELETE_MESSAGE);
    case "not_owner":
      return new createHttpError.Forbidden("not your arrival");
    case "too_late":
      return new createHttpError.Forbidden("too late to change");
    default:
      return assertNever(refusal);
  }
};

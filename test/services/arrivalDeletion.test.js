import { describe, expect, it } from "@jest/globals";

import {
  ARRIVAL_DELETE_WINDOW_MS,
  arrivalDeleteRefusal,
  arrivalDeleteRefusalError,
} from "../../src/services/arrivalDeletion";

const createdAt = new Date("2026-12-09T09:00:00Z");
const arrival = { processed_by: 1, createdAt };
const owner = { id: 1 };
const other = { id: 2 };
const withinWindow = new Date(createdAt.getTime() + ARRIVAL_DELETE_WINDOW_MS - 1000);
const pastWindow = new Date(createdAt.getTime() + ARRIVAL_DELETE_WINDOW_MS + 1000);

describe("arrivalDeleteRefusal", () => {
  it("is null for the owner's unlabelled Arrival within 30 minutes", () => {
    expect(arrivalDeleteRefusal(arrival, owner, 0, withinWindow)).toBeNull();
  });

  it("allows the very end of the window", () => {
    const end = new Date(createdAt.getTime() + ARRIVAL_DELETE_WINDOW_MS);
    expect(arrivalDeleteRefusal(arrival, owner, 0, end)).toBeNull();
  });

  it("refuses a Labelled arrival", () => {
    expect(arrivalDeleteRefusal(arrival, owner, 2, withinWindow)).toBe("labelled");
  });

  it("refuses someone else's Arrival", () => {
    expect(arrivalDeleteRefusal(arrival, other, 0, withinWindow)).toBe("not_owner");
  });

  it("refuses after 30 minutes", () => {
    expect(arrivalDeleteRefusal(arrival, owner, 0, pastWindow)).toBe("too_late");
  });

  it("reports a Labelled arrival first, before owner and window", () => {
    expect(arrivalDeleteRefusal(arrival, other, 1, pastWindow)).toBe("labelled");
  });

  it("reports the owner before the window", () => {
    expect(arrivalDeleteRefusal(arrival, other, 0, pastWindow)).toBe("not_owner");
  });
});

describe("arrivalDeleteRefusalError", () => {
  it("answers 409 for a Labelled arrival, with the message the front shows", () => {
    expect(arrivalDeleteRefusalError("labelled")).toMatchObject({
      status: 409,
      message: "Arrivage étiqueté : supprimez d'abord ses articles",
    });
  });

  it("keeps 403 for the owner and window refusals", () => {
    expect(arrivalDeleteRefusalError("not_owner")).toMatchObject({ status: 403 });
    expect(arrivalDeleteRefusalError("too_late")).toMatchObject({ status: 403 });
  });
});

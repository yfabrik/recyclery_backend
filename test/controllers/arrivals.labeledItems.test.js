import { beforeAll, expect } from "@jest/globals";
import db from "../../src/models/index";

import { createLabeledItem, labelArrival } from "../../src/v1/controllers/items";
import { makeReq, makeRes, expectHttpError } from "./helpers.js";
import { IOValues } from "../../src/constants/categoryIO.js";

const { Category, User, Arrival, LabeledItem } = db;

/*
 * POST /arrivals/:id/labeled-items labels an Arrival as a whole: the server
 * splits its weight and refuses an Arrival already labelled (docs/adr/0002).
 */

let owner;
let other;

const createArrival = (weight, processedBy = owner.id) =>
  Arrival.create({
    weight,
    arrival_date: new Date("2026-12-09T09:00:00Z"),
    arrival_time: "09:00",
    source_type: "apport",
    category_id: 1,
    processed_by: processedBy,
  });

const dialogBody = {
  category_id: 1,
  subcategory_id: 2,
  price: 3,
  quantity: 3,
  condition_state: "good",
  description: "Lot de bols",
};

const label = async (arrivalId, { body = dialogBody, user = owner, query = {} } = {}) => {
  const res = makeRes();
  await labelArrival(
    makeReq({ params: { id: String(arrivalId) }, body, user, query }),
    res,
  );
  return res;
};

beforeAll(async () => {
  await db.sequelize.sync({ force: true });
  await Category.create({ name: "Vaisselle", IO: IOValues.IN | IOValues.OUT });
  await Category.create({ name: "Bols", parent_id: 1, IO: IOValues.IN | IOValues.OUT });
  owner = await User.create({ email: "owner@test.com", username: "owner", role: "employee" });
  other = await User.create({ email: "other@test.com", username: "other", role: "employee" });
});

describe("labelArrival (POST /arrivals/:id/labeled-items)", () => {
  it("creates the items with the split weights, linked to the Arrival, and ignores a weight in the body", async () => {
    const arrival = await createArrival(12.5);

    const res = await label(arrival.id, { body: { ...dialogBody, weight: 99 } });

    expect(res.status).toHaveBeenCalledWith(201);
    const [[payload]] = res.json.mock.calls;
    expect(payload).toMatchObject({ success: true, message: "3 articles créés avec succès" });
    expect(payload.data.map((item) => item.weight)).toEqual([4.17, 4.17, 4.16]);
    for (const item of payload.data) {
      expect(item).toMatchObject({
        arrival_id: arrival.id,
        created_by: owner.id,
        category_id: 1,
        subcategory_id: 2,
        price: 3,
        condition_state: "good",
        description: "Lot de bols",
        status: "available",
        sale_id: null,
      });
      expect(item.barcode).toMatch(/^\d{12}$/);
    }
    expect(await LabeledItem.count({ where: { arrival_id: arrival.id } })).toBe(3);
  });

  it("expands the category like POST /items when asked", async () => {
    const arrival = await createArrival(2);

    const res = await label(arrival.id, {
      body: { ...dialogBody, quantity: 1 },
      query: { include: "category.subcategories" },
    });

    const [[payload]] = res.json.mock.calls;
    expect(payload.message).toBe("Article créé avec succès");
    expect(payload.data).toHaveLength(1);
    expect(payload.data[0].weight).toBe(2);
    expect(payload.data[0].category.subcategories).toEqual([
      expect.objectContaining({ id: 2, name: "Bols" }),
    ]);
  });

  // SQLite ignores the row lock that serialises two requests on MariaDB, so
  // this checks a second request made after the first, not a true race.
  it("answers 409 to a second labelling of the same Arrival", async () => {
    const arrival = await createArrival(5);
    await label(arrival.id);

    await expectHttpError(() => label(arrival.id), 409);
    expect(await LabeledItem.count({ where: { arrival_id: arrival.id } })).toBe(3);
  });

  it("answers 403 to someone who did not record the Arrival", async () => {
    const arrival = await createArrival(5, other.id);

    await expectHttpError(() => label(arrival.id), 403);
    expect(await LabeledItem.count({ where: { arrival_id: arrival.id } })).toBe(0);
  });

  it("answers 404 for an unknown Arrival", async () => {
    await expectHttpError(() => label(999999), 404);
  });

  it("answers 400 when the weight cannot cover the quantity (0.05 kg for 6 items)", async () => {
    const arrival = await createArrival(0.05);

    await expectHttpError(() => label(arrival.id, { body: { ...dialogBody, quantity: 6 } }), 400);
    expect(await LabeledItem.count({ where: { arrival_id: arrival.id } })).toBe(0);
  });
});

describe("createLabeledItem (POST /items)", () => {
  it("still throws away arrival_id", async () => {
    const arrival = await createArrival(7);
    const res = makeRes();

    await createLabeledItem(
      makeReq({
        body: { category_id: 1, price: 1, weight: 1, arrival_id: arrival.id },
        user: owner,
      }),
      res,
    );

    const [[payload]] = res.json.mock.calls;
    expect(payload.data[0].arrival_id).toBeNull();
    expect(await LabeledItem.count({ where: { arrival_id: arrival.id } })).toBe(0);
  });
});

import { beforeAll, describe, expect, it } from "@jest/globals";
import db from "../../src/models/index";

import {
  deleteArrival,
  listArrivals,
  updateArrival,
} from "../../src/v1/controllers/arrivals";
import { labelArrival } from "../../src/v1/controllers/items";
import { makeReq, makeRes, expectHttpError } from "./helpers.js";
import { IOValues } from "../../src/constants/categoryIO.js";
import { toIsoDate } from "../../src/utils/dates.js";

const { Category, User, Arrival, LabeledItem } = db;

/*
 * A Labelled arrival (one with linked Labeled items) cannot be deleted and its
 * weight cannot change. The list tells the front which arrivals it may delete.
 */

let owner;
let other;

const HOUR = 60 * 60 * 1000;

const createArrival = ({
  weight = 6,
  processedBy = owner.id,
  createdAt = new Date(),
  arrivalDate = new Date(),
} = {}) =>
  Arrival.create({
    weight,
    arrival_date: arrivalDate,
    arrival_time: "09:00",
    source_type: "apport",
    category_id: 1,
    subcategory_id: 2,
    processed_by: processedBy,
    createdAt,
  });

const labelIt = async (arrival, quantity = 2) => {
  const res = makeRes();
  await labelArrival(
    makeReq({
      params: { id: String(arrival.id) },
      user: owner,
      body: {
        category_id: 1,
        subcategory_id: 2,
        price: 1,
        quantity,
        condition_state: "good",
        description: "Lot",
      },
    }),
    res,
  );
  return res.json.mock.calls[0][0].data;
};

const del = (arrival, user = owner) =>
  deleteArrival(makeReq({ params: { id: String(arrival.id) }, user }), makeRes());

const updateBody = (arrival, changes) => ({
  category_id: arrival.category_id,
  subcategory_id: arrival.subcategory_id,
  weight: Number(arrival.weight),
  arrival_date: arrival.arrival_date,
  arrival_time: "09:00",
  source_type: arrival.source_type,
  notes: arrival.notes,
  ...changes,
});

const update = async (arrival, changes) => {
  const res = makeRes();
  await updateArrival(
    makeReq({ params: { id: String(arrival.id) }, user: owner, body: updateBody(arrival, changes) }),
    res,
  );
  return res;
};

const list = async (query = {}, user = owner) => {
  const res = makeRes();
  await listArrivals(makeReq({ query, user }), res);
  return res.json.mock.calls[0][0].data;
};

beforeAll(async () => {
  await db.sequelize.sync({ force: true });
  await Category.create({ name: "Vaisselle", IO: IOValues.IN | IOValues.OUT });
  await Category.create({ name: "Bols", parent_id: 1, IO: IOValues.IN | IOValues.OUT });
  await Category.create({ name: "Meubles", IO: IOValues.IN | IOValues.OUT });
  owner = await User.create({ email: "owner@test.com", username: "owner", role: "employee" });
  other = await User.create({ email: "other@test.com", username: "other", role: "employee" });
});

describe("deleteArrival on a Labelled arrival", () => {
  it("answers 409 and keeps the Arrival", async () => {
    const arrival = await createArrival();
    await labelIt(arrival);

    await expect(del(arrival)).rejects.toMatchObject({
      status: 409,
      message: "Arrivage étiqueté : supprimez d'abord ses articles",
    });
    expect(await Arrival.findByPk(arrival.id)).not.toBeNull();
  });

  it("answers 409 even to someone else, past the window", async () => {
    const arrival = await createArrival({ createdAt: new Date(Date.now() - HOUR) });
    await labelIt(arrival);

    await expect(del(arrival, other)).rejects.toMatchObject({ status: 409 });
  });

  it("deletes it again once all its items are deleted, within the window", async () => {
    const arrival = await createArrival();
    await labelIt(arrival);
    await LabeledItem.destroy({ where: { arrival_id: arrival.id } });

    await del(arrival);

    expect(await Arrival.findByPk(arrival.id)).toBeNull();
  });

  it("keeps 403 for someone else's Arrival and for one past the window", async () => {
    const othersArrival = await createArrival({ processedBy: other.id });
    await expectHttpError(() => del(othersArrival), 403);
    const oldArrival = await createArrival({ createdAt: new Date(Date.now() - HOUR) });
    await expectHttpError(() => del(oldArrival), 403);
  });
});

describe("updateArrival on a Labelled arrival", () => {
  it("answers 409 when the weight changes, and keeps the weight", async () => {
    const arrival = await createArrival({ weight: 6 });
    await labelIt(arrival);

    await expect(update(arrival, { weight: 7 })).rejects.toMatchObject({
      status: 409,
      message: "Arrivage étiqueté : son poids ne peut plus changer",
    });
    await arrival.reload();
    expect(Number(arrival.weight)).toBe(6);
  });

  it("lets the Category and the notes change", async () => {
    const arrival = await createArrival({ weight: 6 });
    await labelIt(arrival);

    const res = await update(arrival, { category_id: 3, subcategory_id: null, notes: "corrigé" });

    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    await arrival.reload();
    expect(arrival.category_id).toBe(3);
    expect(arrival.notes).toBe("corrigé");
    expect(Number(arrival.weight)).toBe(6);
  });

  it("still lets the weight of an unlabelled Arrival change", async () => {
    const arrival = await createArrival({ weight: 6 });

    await update(arrival, { weight: 7.5 });

    await arrival.reload();
    expect(Number(arrival.weight)).toBe(7.5);
  });
});

describe("GET /arrivals: labeled_item_count and is_deletable", () => {
  it("reports each case for the caller", async () => {
    const mineFresh = await createArrival();
    const mineLabelled = await createArrival();
    await labelIt(mineLabelled, 3);
    const someoneElses = await createArrival({ processedBy: other.id });
    const mineOld = await createArrival({ createdAt: new Date(Date.now() - HOUR) });

    const byId = new Map((await list()).map((arr) => [arr.id, arr]));

    expect(byId.get(mineFresh.id)).toMatchObject({ labeled_item_count: 0, is_deletable: true });
    expect(byId.get(mineLabelled.id)).toMatchObject({ labeled_item_count: 3, is_deletable: false });
    expect(byId.get(someoneElses.id)).toMatchObject({ labeled_item_count: 0, is_deletable: false });
    expect(byId.get(mineOld.id)).toMatchObject({ labeled_item_count: 0, is_deletable: false });
  });

  it("computes is_deletable for the caller: the other User may delete their own", async () => {
    const someoneElses = await createArrival({ processedBy: other.id });

    const [listed] = (await list({}, other)).filter((arr) => arr.id === someoneElses.id);

    expect(listed).toMatchObject({ is_deletable: true });
  });

  it("counts with pagination too", async () => {
    const arrival = await createArrival();
    await labelIt(arrival, 4);

    const [first] = await list({ page: "1", perPage: "1" });

    expect(first).toMatchObject({ id: arrival.id, labeled_item_count: 4, is_deletable: false });
  });
});

describe("GET /arrivals: mine and created_from / created_to", () => {
  it("mine keeps only the caller's arrivals; mine=false keeps everyone's", async () => {
    const othersArrival = await createArrival({ processedBy: other.id });

    const mine = await list({ mine: "true" });
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((arr) => arr.processed_by === owner.id)).toBe(true);
    expect((await list({ mine: "false" })).map((arr) => arr.id)).toContain(othersArrival.id);
  });

  it("created_* filters on created_at and date_* on arrival_date: a backdated Arrival created today", async () => {
    const backdated = await createArrival({ arrivalDate: new Date("2026-01-15T10:00:00Z") });
    const today = toIsoDate(new Date());

    const createdToday = (await list({ created_from: today, created_to: today })).map((arr) => arr.id);
    const arrivedToday = (await list({ date_from: today, date_to: today })).map((arr) => arr.id);
    const arrivedInJanuary = (await list({ date_from: "2026-01-15", date_to: "2026-01-15" })).map((arr) => arr.id);

    expect(createdToday).toContain(backdated.id);
    expect(arrivedToday).not.toContain(backdated.id);
    expect(arrivedInJanuary).toEqual([backdated.id]);
  });

  it("created_* leaves out an Arrival created on another day", async () => {
    const yesterday = await createArrival({ createdAt: new Date(Date.now() - 48 * HOUR) });
    const today = toIsoDate(new Date());

    expect((await list({ created_from: today })).map((arr) => arr.id)).not.toContain(yesterday.id);
    expect(
      (await list({ created_to: toIsoDate(new Date(Date.now() - 48 * HOUR)) })).map((arr) => arr.id),
    ).toEqual([yesterday.id]);
  });

  it("combines mine and created_*", async () => {
    const mineToday = await createArrival();
    const othersToday = await createArrival({ processedBy: other.id });
    const today = toIsoDate(new Date());

    const ids = (await list({ mine: "true", created_from: today, created_to: today })).map((arr) => arr.id);

    expect(ids).toContain(mineToday.id);
    expect(ids).not.toContain(othersToday.id);
  });
});

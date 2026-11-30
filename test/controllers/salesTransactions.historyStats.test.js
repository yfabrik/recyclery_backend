import { beforeAll, describe, expect, it } from "@jest/globals";
import express from "express";
import request from "supertest";
import { errorHandler } from "../../src/middlewares/errorHandler";
import { router } from "../../src/v1/routes/salesTransactions";
import {
  createCategory,
  createStore,
  recordLinelessSell,
  recordRefund,
  recordSale,
} from "../fixtures/salesAnalytics.js";
import { createOpenSession, createUser } from "../models/helpers.js";

const app = express();
app.use("/sales-transactions", router);
app.use(errorHandler);

const getList = (query) => request(app).get("/sales-transactions").query(query);
const getHistoryStats = (query) =>
  request(app).get("/sales-transactions/stats/history").query(query);

/*
 * March 2026 unless said otherwise.
 *
 * Orgelet, session A                               Orgelet, session B (same register)
 *   s1  3 Mar  Sale 30: card 20 + cash 10 (mixed)    s4 12 Mar  Sale 12 in cash
 *   s2  4 Mar  Sale 15 in cash                       r2 13 Mar  Refund of s3, 20 by card
 *   s3  5 Mar  Sale 20 by card
 *   r1  6 Mar  Refund of s1's 10 € line, in cash   Lons
 *   g1  7 Mar  gift card top-up 25 in cash,          s5  3 Mar  Sale 50 by transfer
 *              no lines (listed, so counted)         s6  9 Mar  Sale 8 by Store credit
 *   c1  8 Mar  cancelled `sell` transaction,         r3 10 Mar  Refund of s5's 20 € line, by transfer
 *              40 by card (listed, so counted)       s7  2 Apr  Sale 35 by card
 */
const tx = {};
let orgelet;
let lons;
let orgeletSessionB;

beforeAll(async () => {
  const category = await createCategory({ name: "Vaisselle" });
  orgelet = await createStore("Orgelet");
  lons = await createStore("Lons");
  orgeletSessionB = await createOpenSession({
    registerId: orgelet.register.id,
    userId: (await createUser()).id,
  });
  const line = (price) => ({ price, category });

  const s1 = await recordSale(orgelet.session, {
    at: "2026-03-03T10:00:00Z",
    lines: [line(10), line(20)],
    payments: [
      { method: "card", amount: 20 },
      { method: "cash", amount: 10 },
    ],
  });
  tx.s1 = s1.sale;
  tx.s2 = (await recordSale(orgelet.session, {
    at: "2026-03-04T10:00:00Z",
    lines: [line(15)],
    payments: [{ method: "cash", amount: 15 }],
  })).sale;
  const s3 = await recordSale(orgelet.session, {
    at: "2026-03-05T10:00:00Z",
    lines: [line(20)],
    payments: [{ method: "card", amount: 20 }],
  });
  tx.s3 = s3.sale;
  tx.r1 = (await recordRefund(orgelet.session, {
    at: "2026-03-06T10:00:00Z",
    sale: s1.sale,
    lines: [{ item: s1.items[0] }],
    method: "cash",
  })).refund;
  tx.g1 = await recordLinelessSell(orgelet.session, { at: "2026-03-07T10:00:00Z", amount: 25 });
  tx.c1 = (await recordSale(orgelet.session, {
    at: "2026-03-08T10:00:00Z",
    lines: [line(40)],
    payments: [{ method: "card", amount: 40 }],
    status: "cancelled",
  })).sale;

  tx.s4 = (await recordSale(orgeletSessionB, {
    at: "2026-03-12T10:00:00Z",
    lines: [line(12)],
    payments: [{ method: "cash", amount: 12 }],
  })).sale;
  tx.r2 = (await recordRefund(orgeletSessionB, {
    at: "2026-03-13T10:00:00Z",
    sale: s3.sale,
    lines: [{ item: s3.items[0] }],
    method: "card",
  })).refund;

  const s5 = await recordSale(lons.session, {
    at: "2026-03-03T11:00:00Z",
    lines: [line(30), line(20)],
    payments: [{ method: "transfer", amount: 50 }],
  });
  tx.s5 = s5.sale;
  tx.s6 = (await recordSale(lons.session, {
    at: "2026-03-09T10:00:00Z",
    lines: [line(8)],
    payments: [{ method: "giftcard", amount: 8 }],
  })).sale;
  tx.r3 = (await recordRefund(lons.session, {
    at: "2026-03-10T10:00:00Z",
    sale: s5.sale,
    lines: [{ item: s5.items[1] }],
    method: "transfer",
  })).refund;
  tx.s7 = (await recordSale(lons.session, {
    at: "2026-04-02T10:00:00Z",
    lines: [line(35)],
    payments: [{ method: "card", amount: 35 }],
  })).sale;
});

const ids = (...names) => names.map((name) => tx[name].id).sort((a, b) => a - b);

/**
 * Every filter the history sends, with the transactions the list shows for it.
 * Functions, as the fixture only exists once beforeAll has run.
 */
const filters = [
  {
    name: "no filter",
    query: () => ({}),
    expected: () => ids("s1", "s2", "s3", "r1", "g1", "c1", "s4", "r2", "s5", "s6", "r3", "s7"),
  },
  {
    name: "store_id",
    query: () => ({ store_id: String(orgelet.store.id) }),
    expected: () => ids("s1", "s2", "s3", "r1", "g1", "c1", "s4", "r2"),
  },
  {
    name: "session",
    query: () => ({ session: String(orgeletSessionB.id) }),
    expected: () => ids("s4", "r2"),
  },
  {
    name: "dates",
    query: () => ({ date_from: "2026-03-03", date_to: "2026-03-05" }),
    expected: () => ids("s1", "s2", "s3", "s5"),
  },
  {
    name: "type",
    query: () => ({ type: "refund" }),
    expected: () => ids("r1", "r2", "r3"),
  },
  {
    name: "payment_method",
    query: () => ({ payment_method: "cash" }),
    expected: () => ids("s2", "r1", "g1", "s4"),
  },
  {
    name: "transaction_number",
    query: () => ({ transaction_number: String(tx.s3.id) }),
    expected: () => ids("s3"),
  },
  {
    name: "store_id, type and dates together",
    query: () => ({
      store_id: String(lons.store.id),
      type: "sell",
      date_from: "2026-03-01",
      date_to: "2026-03-31",
    }),
    expected: () => ids("s5", "s6"),
  },
];

const sumCounts = (rows) => rows.reduce((sum, row) => sum + row.count, 0);

/** The breakdown worked out by hand from the list's own rows. */
const breakdownOf = (rows, keyOf) => {
  const byKey = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    const totals = byKey.get(key) ?? { key, count: 0, amount: 0 };
    totals.count += 1;
    totals.amount += row.transactionType === "refund" ? -row.total_amount : row.total_amount;
    byKey.set(key, totals);
  }
  return [...byKey.values()]
    .map((totals) => ({ ...totals, amount: Math.round(totals.amount * 100) / 100 }))
    .sort((a, b) => a.key.localeCompare(b.key));
};
const byKey = (rows) => [...rows].sort((a, b) => a.key.localeCompare(b.key));

describe("GET /sales-transactions/stats/history agrees with GET /sales-transactions", () => {
  it.each(filters)("$name", async ({ query: queryOf, expected }) => {
    const query = queryOf();

    const list = await getList(query);
    const stats = await getHistoryStats(query);

    expect(list.status).toBe(200);
    expect(list.body.data.map((row) => row.id).sort((a, b) => a - b)).toEqual(expected());
    expect(stats.status).toBe(200);

    const { by_transaction_type, by_payment_method } = stats.body.data;
    expect(sumCounts(by_transaction_type)).toBe(list.body.pagination.total);
    expect(sumCounts(by_payment_method)).toBe(list.body.pagination.total);
    expect(byKey(by_transaction_type)).toEqual(
      breakdownOf(list.body.data, (row) => row.transactionType),
    );
    expect(byKey(by_payment_method)).toEqual(
      breakdownOf(list.body.data, (row) => row.payment_method),
    );
  });

  it("ignores page, perPage and include, and counts every listed transaction", async () => {
    const query = { store_id: String(orgelet.store.id) };

    const page = await getList({ ...query, page: "1", perPage: "2", include: "payments,items" });
    const stats = await getHistoryStats({ ...query, page: "2", perPage: "2", include: "payments" });

    expect(page.body.data).toHaveLength(2);
    expect(page.body.pagination.total).toBe(8);
    expect(sumCounts(stats.body.data.by_transaction_type)).toBe(8);
    expect(sumCounts(stats.body.data.by_payment_method)).toBe(8);
  });
});

describe("GET /sales-transactions/stats/history", () => {
  it("breaks every transaction down by type and by payment method, largest count first", async () => {
    const res = await getHistoryStats({});

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      by_transaction_type: [
        { key: "sell", count: 9, amount: 235 },
        { key: "refund", count: 3, amount: -50 },
      ],
      // Ties keep the payment methods' order: cash, card, check, giftcard, mixed, transfer.
      by_payment_method: [
        { key: "cash", count: 4, amount: 42 },
        { key: "card", count: 4, amount: 75 },
        { key: "transfer", count: 2, amount: 30 },
        { key: "giftcard", count: 1, amount: 8 },
        { key: "mixed", count: 1, amount: 30 },
      ],
    });
  });

  it("takes a Refund off its payment method and gives `refund` a negative amount", async () => {
    const res = await getHistoryStats({ session: String(orgelet.session.id) });

    const { by_transaction_type, by_payment_method } = res.body.data;
    expect(by_transaction_type).toEqual([
      { key: "sell", count: 5, amount: 130 },
      { key: "refund", count: 1, amount: -10 },
    ]);
    // s2 15 + g1 25 − r1 10
    expect(by_payment_method).toContainEqual({ key: "cash", count: 3, amount: 30 });
  });

  it("counts a mixed payment once, under mixed, and not under the methods of its Payments", async () => {
    const res = await getHistoryStats({ date_from: "2026-03-03", date_to: "2026-03-03" });

    // s1 (card 20 + cash 10) and s5 (transfer 50)
    expect(res.body.data.by_payment_method).toEqual([
      { key: "mixed", count: 1, amount: 30 },
      { key: "transfer", count: 1, amount: 50 },
    ]);
  });

  it("never counts another store's transactions when store_id is set", async () => {
    const res = await getHistoryStats({ store_id: String(orgelet.store.id) });

    const { by_transaction_type, by_payment_method } = res.body.data;
    expect(by_transaction_type).toEqual([
      { key: "sell", count: 6, amount: 142 },
      { key: "refund", count: 2, amount: -30 },
    ]);
    // Lons's transfer and Store credit Sales and its Refund are left out.
    expect(by_payment_method).toEqual([
      { key: "cash", count: 4, amount: 42 },
      { key: "card", count: 3, amount: 40 },
      { key: "mixed", count: 1, amount: 30 },
    ]);
  });

  it("gives empty lists when nothing is listed", async () => {
    const res = await getHistoryStats({ date_from: "2027-01-01", date_to: "2027-01-31" });

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ by_transaction_type: [], by_payment_method: [] });
  });

  it("rejects a query the list rejects", async () => {
    const list = await getList({ payment_method: "bitcoin" });
    const stats = await getHistoryStats({ payment_method: "bitcoin" });

    expect(list.status).toBe(400);
    expect(stats.status).toBe(400);
  });
});

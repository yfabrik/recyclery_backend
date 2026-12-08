import { beforeAll, expect } from "@jest/globals";
import db from "../../src/models/index";
import { closeCashSession, openCashSession } from "../../src/v1/controllers/cashSession";
import { makeReq, makeRes } from "./helpers.js";
import { createRecyclery, createUser } from "../models/helpers.js";

const { CashRegister, CashSession } = db;

/*
 * A User has at most one open Cash session. The controller checks first, but
 * a double click sends two requests together and both pass the check, so the
 * database has to refuse the second one too.
 */

let store;
let register;

const openBody = () => ({
  store_id: store.id,
  cash_register_id: register.id,
  opening_amount: 100,
});

const openAs = (user, body = openBody()) =>
  openCashSession(makeReq({ body, user: { id: user.id, role: "employee" } }), makeRes());

const openSessionsOf = (user) =>
  CashSession.count({ where: { user_id: user.id, status: "open" } });

beforeAll(async () => {
  await db.sequelize.sync({ force: true });
  store = await createRecyclery();
  register = await CashRegister.create({
    name: "Caisse",
    recyclery_id: store.id,
    is_active: true,
  });
});

describe("one open Cash session per User", () => {
  it("opens only one session when the same User opens twice at once", async () => {
    const user = await createUser();

    const results = await Promise.allSettled([openAs(user), openAs(user)]);

    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    const rejected = results.find((result) => result.status === "rejected");
    expect(rejected.reason).toMatchObject({ status: 409 });
    expect(await openSessionsOf(user)).toBe(1);
  });

  it("answers the second open with a French 409", async () => {
    const user = await createUser();
    await openAs(user);

    await expect(openAs(user)).rejects.toMatchObject({
      status: 409,
      message: expect.stringMatching(/déjà/),
    });
  });

  it("lets two different Users each hold an open session", async () => {
    const first = await createUser();
    const second = await createUser();

    await Promise.all([openAs(first), openAs(second)]);

    expect(await openSessionsOf(first)).toBe(1);
    expect(await openSessionsOf(second)).toBe(1);
  });

  it("lets a User open a new session once the previous one is closed", async () => {
    const user = await createUser();
    const opened = await openAs(user);
    const sessionId = (await CashSession.findOne({ where: { user_id: user.id } })).id;
    expect(opened).toBeUndefined();

    await closeCashSession(
      makeReq({
        params: { id: sessionId },
        body: { closing_amount: 100 },
        user: { id: user.id, role: "employee" },
      }),
      makeRes(),
    );
    await openAs(user);

    expect(await CashSession.count({ where: { user_id: user.id } })).toBe(2);
    expect(await openSessionsOf(user)).toBe(1);
  });

  it("is enforced by the database, not only by the controller", async () => {
    const user = await createUser();
    const row = {
      cash_register_id: register.id,
      user_id: user.id,
      opening_amount: 50,
      status: "open",
    };
    await CashSession.create(row);

    await expect(CashSession.create(row)).rejects.toMatchObject({
      name: "SequelizeUniqueConstraintError",
    });
    await CashSession.create({ ...row, status: "close" });
    await CashSession.create({ ...row, status: "close" });
    expect(await CashSession.count({ where: { user_id: user.id } })).toBe(3);
  });
});

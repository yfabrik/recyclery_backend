import { beforeAll, expect } from "@jest/globals";
import db from "../../src/models/index";
import { findUsersWithSeveralOpenCashSessions } from "../../src/services/cashSessions";
import { createRecyclery, createUser } from "../models/helpers.js";

const { CashRegister, CashSession } = db;

/*
 * Lists the Users that still hold several open Cash sessions: the one-off
 * check to run before the migration that enforces one per User refuses them.
 * The unique index is dropped here to recreate the data the bug left behind.
 */

let register;
const open = (user, status = "open") =>
  CashSession.create({
    cash_register_id: register.id,
    user_id: user.id,
    opening_amount: 100,
    status,
  });

beforeAll(async () => {
  await db.sequelize.sync({ force: true });
  await db.sequelize.query("DROP INDEX IF EXISTS cash_sessions_one_open_per_user");
  const store = await createRecyclery();
  register = await CashRegister.create({ name: "Caisse", recyclery_id: store.id });
});

describe("findUsersWithSeveralOpenCashSessions", () => {
  it("lists a User with two open sessions, oldest first, and ignores the rest", async () => {
    const doubled = await createUser({ username: "doubled" });
    const single = await createUser({ username: "single" });
    const closedAndOpen = await createUser({ username: "closed_and_open" });
    const first = await open(doubled);
    const second = await open(doubled);
    await open(single);
    await open(closedAndOpen, "close");
    await open(closedAndOpen);

    const found = await findUsersWithSeveralOpenCashSessions();

    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ user_id: doubled.id, username: "doubled" });
    expect(found[0].sessions.map((session) => session.id)).toEqual([first.id, second.id]);
    expect(found[0].sessions[0]).toMatchObject({ cash_register_id: register.id });
  });

  it("returns nothing when no User has several", async () => {
    await CashSession.destroy({ where: {} });
    await open(await createUser());

    expect(await findUsersWithSeveralOpenCashSessions()).toEqual([]);
  });
});

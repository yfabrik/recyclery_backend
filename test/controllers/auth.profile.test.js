import { beforeAll, expect } from "@jest/globals";
import db from "../../src/models/index";
import { updateProfile, userProfile } from "../../src/v1/controllers/auth";
import { makeReq, makeRes } from "./helpers.js";

const { User, Recyclery } = db;
const lastLogin = new Date("2026-03-04T08:30:00.000Z");
let manager;
let employee;
let store;

beforeAll(async () => {
  await db.sequelize.sync({ force: true });
  manager = await User.create({
    username: "profile-manager",
    email: "profile-manager@test.com",
    password: "SecurePassword123!",
    role: "manager",
    last_login: lastLogin,
  });
  employee = await User.create({
    username: "profile-employee",
    email: "profile-employee@test.com",
    password: "SecurePassword123!",
    role: "employee",
  });
  store = await Recyclery.create({ name: "Magasin A", manager_id: manager.id });
  await Recyclery.create({ name: "Magasin sans manager" });
});

const sentData = (res) => res.json.mock.calls[0][0].data;

describe("own profile", () => {
  it("returns account dates and the Stores the User manages", async () => {
    const res = makeRes();

    await userProfile(makeReq({ user: manager }), res);

    expect(sentData(res).user).toMatchObject({
      createdAt: manager.createdAt.toISOString(),
      last_login: lastLogin.toISOString(),
      managedStores: [expect.objectContaining({ id: store.id, name: "Magasin A" })],
    });
    expect(sentData(res).user.managedStores).toHaveLength(1);
  });

  it("returns no Store and no last login for a User who has none", async () => {
    const res = makeRes();

    await userProfile(makeReq({ user: employee }), res);

    expect(sentData(res).user).toMatchObject({
      last_login: null,
      managedStores: [],
    });
  });

  it("keeps those values in the answer to a profile update", async () => {
    const res = makeRes();

    await updateProfile(
      makeReq({
        user: manager,
        body: { username: "renamed", email: manager.email, phone: null },
      }),
      res,
    );

    expect(sentData(res)).toMatchObject({
      username: "renamed",
      createdAt: manager.createdAt.toISOString(),
      last_login: lastLogin.toISOString(),
      managedStores: [expect.objectContaining({ name: "Magasin A" })],
    });
  });
});

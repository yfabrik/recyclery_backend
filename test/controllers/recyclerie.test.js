import { beforeAll, afterAll, jest, expect } from "@jest/globals";
import db from "../../src/models/index";
import {
  createRecyclerie,
  deleteRecyclerie,
  detailRecyclerie,
  listRecycleries,
  updateRecyclerie,
} from "../../src/v1/controllers/recycleries";
import { makeReq, makeRes } from "./helpers.js";

beforeAll(async () => {
  await db.sequelize.sync({ force: true });
});

afterAll(async () => {
  // Global teardown handles database cleanup
});

describe("recyclery controller functions", () => {
  it("should create recyclery", async () => {
    const body = {
      name: "Recyclerie Test Orgelet",
      address: "123 Rue de la Recyclerie",
      phone: "+33 1 23 45 67 89",
      email: "recyclery.orgelet@test.com",
      city: "Orgelet",
      postal_code: "39270",
    };
    const req = {
      query: {},
      user: { id: 1, role: "admin" },
      body,
    };

    const res = {
      json: jest.fn(),
      status: jest.fn().mockReturnThis(),
    };

    await createRecyclerie(req, res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        data: expect.objectContaining({
          id: 1,
          name: "Recyclerie Test Orgelet",
          address: "123 Rue de la Recyclerie",
          phone: "+33 1 23 45 67 89",
          email: "recyclery.orgelet@test.com",
          city: "Orgelet",
          postal_code: "39270",
          is_active: true,
        }),
        message: "Recyclerie créée avec succès",
      }),
    );
  });

  it("should list recyclery", async () => {
    const req = {
      query: {},
      user: { id: 1, role: "admin" },
    };

    const res = {
      json: jest.fn(),
    };

    await listRecycleries(req, res);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        data: [
          expect.objectContaining({
            id: 1,
            name: "Recyclerie Test Orgelet",
            address: "123 Rue de la Recyclerie",
            email: "recyclery.orgelet@test.com",
            city: "Orgelet",
            postal_code: "39270",
            is_active: true,
            manager_id: null,
          }),
        ],
      }),
    );
  });

  it("should find recyclery 1", async () => {
    const req = {
      query: {},
      user: { id: 1, role: "admin" },
      params: { id: 1 },
    };

    const res = {
      json: jest.fn(),
    };

    await detailRecyclerie(req, res);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        data: expect.objectContaining({
          id: 1,
          name: "Recyclerie Test Orgelet",
          email: "recyclery.orgelet@test.com",
          caisses: [],
        }),
      }),
    );
  });

  it("should update recyclery 1", async () => {
    const req = {
      query: {},
      user: { id: 1, role: "admin" },
      params: { id: 1 },
      body: { name: "updated" },
    };

    const res = {
      json: jest.fn(),
    };

    await updateRecyclerie(req, res);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: "updated",
        }),
        success: true,
      }),
    );
  });

  it("rejects duplicate store name", async () => {
    const res = makeRes();
    await expect(
      createRecyclerie(
        makeReq({
          body: {
            name: "updated",
            address: "dup",
            email: "dup@test.com",
          },
        }),
        res,
      ),
    ).rejects.toMatchObject({
      name: "SequelizeUniqueConstraintError",
      fields: ["name"],
    });
  });

  it("trims store name on create", async () => {
    const res = makeRes();
    await createRecyclerie(
      makeReq({
        body: {
          name: "  Trim Recyclerie  ",
          address: "addr",
          email: "trim2@test.com",
        },
      }),
      res,
    );
    expect(res.json.mock.calls[0][0].data.name).toBe("Trim Recyclerie");
  });

  it("should delete recyclery", async () => {
    const req = {
      query: {},
      user: { id: 1, role: "admin" },
      params: { id: 1 },
    };

    const res = {
      json: jest.fn(),
    };

    await deleteRecyclerie(req, res);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Recyclerie supprimée avec succès" }),
    );
  });
  it("shouldn't find recyclery 1", async () => {
    const req = {
      query: {},
      user: { id: 1, role: "admin" },
      params: { id: 1 },
    };

    const res = {
      json: jest.fn(),
    };

    await expect(detailRecyclerie(req, res)).rejects.toMatchObject({
      status: 404,
    });
  });
});

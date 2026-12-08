import { beforeAll, afterAll, expect, jest } from "@jest/globals";
import db from "../../src/models/index";
import {
  createCollectionPoint,
  deleteCollectionPoint,
  detailCollectionPoint,
  listCollectionPoints,
  updateCollectionPoint,
} from "../../src/v1/controllers/collectionPoints";
import { makeReq, makeRes } from "./helpers.js";
const { User, CollectionPoint } = db;

beforeAll(async () => {
  await db.sequelize.sync({ force: true });

  await User.create({
    email: "employee@test.com",
    username: "testemployee",
    role: "employee",
  });
});

afterAll(async () => {
  // Global teardown handles database cleanup
});

describe("collection points controller functions", () => {
  it("should create a collection point", async () => {
    const body = {
      name: "Point de collecte Centre-ville",
      address: "45 Avenue Principale",
      city: "Orgelet",
      postal_code: "39270",
      contact_person: "JeanDupont",
      contact_phone: "+33 1 23 45 67 89",
      contact_email: "collecte.centreville@test.com",
      type: "standard",
      notes: "Point de collecte principal - accès facile",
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

    await createCollectionPoint(req, res);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          id: 1,
          name: "Point de collecte Centre-ville",
          city: "Orgelet",
        }),
        success: true,
      }),
    );
  });

  it("rejects duplicate collection point name", async () => {
    const res = makeRes();
    await expect(
      createCollectionPoint(
        makeReq({
          body: {
            name: "Point de collecte Centre-ville",
            address: "dup addr",
            city: "Orgelet",
            postal_code: "39270",
          },
        }),
        res,
      ),
    ).rejects.toMatchObject({
      name: "SequelizeUniqueConstraintError",
    });
  });

  it("trims collection point name on create", async () => {
    const res = makeRes();
    await createCollectionPoint(
      makeReq({
        body: {
          name: "  Trimmed Point  ",
          address: "12 Rue",
          city: "Orgelet",
          postal_code: "39270",
        },
      }),
      res,
    );
    expect(res.json.mock.calls[0][0].data.name).toBe("Trimmed Point");
  });

  it("should create another point with different name", async () => {
    const body = {
      name: "Autre point",
      address: "12 Rue Autre",
      city: "Orgelet",
      postal_code: "39270",
      contact_person: "AutreContact",
      contact_email: "collecte.centreville@test.com",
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

    await createCollectionPoint(req, res);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        data: expect.objectContaining({
          name: "Autre point",
          contact_email: "collecte.centreville@test.com",
        }),
      }),
    );
  });
  it("should find the point id 1", async () => {
    const req = {
      query: {},
      user: { id: 1, role: "admin" },
      params: { id: 1 },
    };

    const res = {
      json: jest.fn(),
      status: jest.fn().mockReturnThis(),
    };

    await detailCollectionPoint(req, res);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          id: 1,
          name: "Point de collecte Centre-ville",
          address: "45 Avenue Principale",
          city: "Orgelet",
          postal_code: "39270",
          contact_person: "JeanDupont",
          contact_email: "collecte.centreville@test.com",
          type: "standard",
          notes: "Point de collecte principal - accès facile",
          Recyclery: null,
          TaskSchedules: [],
        }),
        success: true,
      }),
    );
  });
  it("should update the collection point", async () => {
    const req = {
      query: {},
      user: { id: 1, role: "admin" },
      params: { id: 1 },
      body: {
        name: "Point de collecte Centre-ville Mise à jour",
        address: "50 Avenue Principale",
        city: "Orgelet",
        postal_code: "39270",
        contact_email: "collecte.centreville@test.com",
      },
    };

    const res = {
      json: jest.fn(),
      status: jest.fn().mockReturnThis(),
    };

    await updateCollectionPoint(req, res);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: "Point de collecte Centre-ville Mise à jour",
          address: "50 Avenue Principale",
          city: "Orgelet",
          postal_code: "39270",
        }),
        success: true,
      }),
    );
  });

  it("should list points", async () => {
    const req = {
      query: {},
      user: { id: 1, role: "admin" },
    };

    const res = {
      json: jest.fn(),
      status: jest.fn().mockReturnThis(),
    };

    await listCollectionPoints(req, res);

    const payload = res.json.mock.calls[0][0];
    expect(payload.success).toBe(true);
    expect(payload.data).toHaveLength(3);
    expect(payload.data.map((point) => point.name).sort()).toEqual([
      "Autre point",
      "Point de collecte Centre-ville Mise à jour",
      "Trimmed Point",
    ]);
  });

  it("should delete point 1", async () => {
    const req = {
      params: { id: 1 },
      user: { id: 1, role: "admin" },
    };

    const res = {
      json: jest.fn(),
      status: jest.fn().mockReturnThis(),
    };

    await deleteCollectionPoint(req, res);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "Point de collecte supprimé avec succès",
        success: true,
      }),
    );
    expect(await CollectionPoint.findByPk(1)).toBeNull();
  });
});

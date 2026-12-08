import { beforeAll, afterAll, jest, expect } from "@jest/globals";
import db from "../../src/models/index";
import {
  createLabeledItem,
  deleteLabeledItem,
  listLabeledItem,
} from "../../src/v1/controllers/items";
const { Recyclery, Category, User, LabeledItem } = db;

beforeAll(async () => {
  await db.sequelize.sync({ force: true });
  await Recyclery.create({
    name: "Recyclerie Test Orgelet",
    address: "123 Rue de la Recyclerie",
    phone: "+33 1 23 45 67 89",
    email: "recyclery.orgelet@test.com",
    city: "Orgelet",
    postal_code: "39270",
  });
  await Category.create({ name: "Électronique" });
  await Category.create({ name: "Ordinateurs", parent_id: 1 });
  await User.create({
    email: "employee@test.com",
    username: "testemployee",
    role: "employee",
  });
});

afterAll(async () => {
  // Global teardown handles database cleanup
});

describe("item controller functions", () => {
  it("should create a labeled item", async () => {
    const body = {
      name: "Ordinateur portable Dell Latitude",
      description:
        "Ordinateur portable Dell Latitude E5420, Intel Core i5, 8GB RAM, 500GB HDD, écran 14 pouces",
      category_id: 1,
      subcategory_id: 2,
      weight: 2.5,
      price: 250.0,
      cost: 150.0,
      condition_state: "good",
      location: "Rayon Électronique - Étagère A3",
      selling_price: 250.0,
      recyclery_id: 1,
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

    await createLabeledItem(req, res);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        message: "Article créé avec succès",
        data: [
          expect.objectContaining({
            id: 1,
            description:
              "Ordinateur portable Dell Latitude E5420, Intel Core i5, 8GB RAM, 500GB HDD, écran 14 pouces",
            category_id: 1,
            weight: 2.5,
          }),
        ],
      }),
    );
  });

  it("should create multiple labeled items when quantity is set", async () => {
    const body = {
      description: "Bulk labeled items",
      category_id: 1,
      subcategory_id: 2,
      weight: 1,
      price: 10,
      recyclery_id: 1,
      quantity: 3,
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

    await createLabeledItem(req, res);

    const payload = res.json.mock.calls[0][0];
    expect(payload.success).toBe(true);
    expect(payload.message).toBe("3 articles créés avec succès");
    expect(payload.data).toHaveLength(3);
    const ids = payload.data.map((item) => item.id);
    expect(new Set(ids).size).toBe(3);
  });

  it("should include category subcategories when requested", async () => {
    const body = {
      description: "Item with expanded category",
      category_id: 1,
      subcategory_id: 2,
      weight: 1,
      price: 10,
      recyclery_id: 1,
    };
    const req = {
      query: { include: "category.subcategories" },
      user: { id: 1, role: "admin" },
      body,
    };
    const res = {
      json: jest.fn(),
      status: jest.fn().mockReturnThis(),
    };

    await createLabeledItem(req, res);

    const payload = res.json.mock.calls[0][0];
    expect(payload.data).toHaveLength(1);
    expect(payload.data[0].category.subcategories).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 2, name: "Ordinateurs" }),
      ]),
    );
  });

  it("should list items", async () => {
    const req = {
      query: { store_id: 1 },
      user: { id: 1, role: "admin" },
    };

    const res = {
      json: jest.fn(),
    };

    await listLabeledItem(req, res);

    const payload = res.json.mock.calls[0][0];
    expect(payload.success).toBe(true);
    expect(payload.data.map((item) => item.id).sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5,
    ]);
    expect(payload.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 1,
          description:
            "Ordinateur portable Dell Latitude E5420, Intel Core i5, 8GB RAM, 500GB HDD, écran 14 pouces",
        }),
        expect.objectContaining({ id: 5, description: "Item with expanded category" }),
      ]),
    );
    expect(payload.pagination).toMatchObject({ total: 5 });
  });

  it("should list items filtered by category", async () => {
    // an item in another category, which the filter must leave out
    const meubles = await Category.create({ name: "Meubles" });
    const other = await LabeledItem.create({
      description: "Chaise",
      category_id: meubles.id,
      recyclery_id: 1,
      created_by: 1,
      price: 5,
    });

    const req = {
      query: {
        store_id: 1,
        category_id: 1,
      },
      user: { id: 1, role: "admin" },
    };

    const res = {
      json: jest.fn(),
    };

    await listLabeledItem(req, res);

    const payload = res.json.mock.calls[0][0];
    expect(payload.success).toBe(true);
    expect(payload.data.map((item) => item.id).sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5,
    ]);
    expect(payload.data.map((item) => item.id)).not.toContain(other.id);
    expect(payload.data.every((item) => item.category_id === 1)).toBe(true);
  });

  it.skip("should list items with search query", async () => {
    const req = {
      query: {
        store_id: 1,
        search: "Dell",
      },
      user: { id: 1, role: "admin" },
    };

    const res = {
      json: jest.fn(),
    };

    await listLabeledItem(req, res);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [
          expect.objectContaining({
            id: 1,
            description:
              "Ordinateur portable Dell Latitude E5420, Intel Core i5, 8GB RAM, 500GB HDD, écran 14 pouces",
          }),
        ],
        success: true,
      }),
    );
  });

  it("should delete labeled item", async () => {
    const req = {
      query: { store_id: 1 },
      user: { id: 1, role: "admin" },
      params: { id: 1 },
    };

    const res = {
      json: jest.fn(),
    };

    await deleteLabeledItem(req, res);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "Article supprimé avec succès",
        success: true,
      }),
    );
  });
});

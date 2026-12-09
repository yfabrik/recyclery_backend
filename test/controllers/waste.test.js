import { beforeAll, afterAll, expect, jest } from "@jest/globals";
import db from "../../src/models/index";
import {
  createWaste,
  detailWaste,
  listWaste,
  wasteStats,
} from "../../src/v1/controllers/waste";
const { User, Category } = db;

beforeAll(async () => {
  await db.sequelize.sync({ force: true });

  await User.create({
    email: "employee@test.com",
    username: "testemployee",
    role: "employee",
  });
  await Category.create({ name: "Déchets électroniques" });
  await Category.create({ name: "Déchets non recyclables", parent_id: 1 });
});

afterAll(async () => {
  // Global teardown handles database cleanup
});

describe("waste controller functions", () => {
  it("should create a waste disposal record", async () => {
    const disposalDate = new Date("2026-01-28T10:00:00Z");
    const body = {
      disposal_date: disposalDate,
      category_id: 1,
      subcategory_id: 2,
      disposal_type: "landfill",
      weight_kg: 125.5,
      volume_m3: 2.5,
      transport_method: "truck",
      transport_company: "Transport Vert",
      transport_cost: 150.0,
      notes: "Déchets non recyclables - envoi vers décharge agréée",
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

    await createWaste(req, res);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        message: "Sortie de déchets créée avec succès",
        data: expect.objectContaining({
          id: 1,
          disposal_type: "landfill",
          weight_kg: 125.5,
          category_id: 1,
          subcategory_id: 2,
          created_by: 1,
          transport_company: "Transport Vert",
          notes: "Déchets non recyclables - envoi vers décharge agréée",
        }),
      }),
    );
  });
  it("should find the waste id 1", async () => {
    const req = {
      query: {},
      user: { id: 1, role: "admin" },
      params: { id: 1 },
    };

    const res = {
      json: jest.fn(),
      status: jest.fn().mockReturnThis(),
    };

    await detailWaste(req, res);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        data: expect.objectContaining({
          id: 1,
          disposal_type: "landfill",
          weight_kg: 125.5,
          category_id: 1,
          subcategory_id: 2,
          created_by: 1,
          transport_company: "Transport Vert",
          notes: "Déchets non recyclables - envoi vers décharge agréée",
          category: expect.objectContaining({ id: 1, name: "Déchets électroniques" }),
          subcategory: expect.objectContaining({
            id: 2,
            name: "Déchets non recyclables",
          }),
        }),
      }),
    );
  });

  it("should list wastes", async () => {
    const req = {
      query: {},
      user: { id: 1, role: "admin" },
    };

    const res = {
      json: jest.fn(),
      status: jest.fn().mockReturnThis(),
    };

    await listWaste(req, res);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        data: [
          expect.objectContaining({ id: 1, disposal_type: "landfill", weight_kg: 125.5 }),
        ],
        pagination: {
          page: 1,
          perPage: 1,
          total: 1,
          totalPages: 1,
          hasNext: false,
          hasPrevious: false,
        },
      }),
    );
  });

  it("should compute stats and apply the list filters to them", async () => {
    const stats = async (query) => {
      const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };
      await wasteStats({ query, user: { id: 1, role: "admin" } }, res);
      return res.json.mock.calls[0][0].data;
    };

    expect(await stats({})).toEqual(
      expect.objectContaining({ total_disposals: 1, landfill_disposals: 1 }),
    );
    expect(await stats({ disposal_type: "landfill" })).toEqual(
      expect.objectContaining({ total_disposals: 1, total_weight_kg: 125.5 }),
    );
    expect(await stats({ disposal_type: "eco_organism" })).toEqual(
      expect.objectContaining({ total_disposals: 0 }),
    );
    expect(await stats({ disposal_type: "landfill" })).toEqual(
      expect.objectContaining({ eco_organism_disposals: 0, landfill_disposals: 1 }),
    );
    expect(await stats({ category_id: 1 })).toEqual(
      expect.objectContaining({ total_disposals: 1, total_weight_kg: 125.5 }),
    );
    expect(await stats({ category_id: 2 })).toEqual(
      expect.objectContaining({ total_disposals: 0 }),
    );
  });

  it("should only count the disposals inside the stats date range", async () => {
    const stats = async (query) => {
      const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };
      await wasteStats({ query, user: { id: 1, role: "admin" } }, res);
      return res.json.mock.calls[0][0].data;
    };

    expect(
      await stats({ date_from: "2026-01-22", date_to: "2026-01-28" }),
    ).toEqual(
      expect.objectContaining({ total_disposals: 1, total_weight_kg: 125.5 }),
    );
    expect(
      await stats({ date_from: "2026-01-29", date_to: "2026-02-04" }),
    ).toEqual(expect.objectContaining({ total_disposals: 0 }));
    expect(await stats({ date_to: "2026-01-27" })).toEqual(
      expect.objectContaining({ total_disposals: 0 }),
    );
  });

  it("should reject a stats date range that is not an ISO date", async () => {
    const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };
    await expect(
      wasteStats({ query: { date_from: "28/01/2026" }, user: { id: 1 } }, res),
    ).rejects.toMatchObject({
      name: "ZodError",
      issues: [expect.objectContaining({ path: ["date_from"] })],
    });
  });

  it("should list wastes with paginated metadata", async () => {
    const req = {
      query: { page: 1, perPage: 10 },
      user: { id: 1, role: "admin" },
    };

    const res = {
      json: jest.fn(),
      status: jest.fn().mockReturnThis(),
    };

    await listWaste(req, res);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        data: [
          expect.objectContaining({ id: 1, disposal_type: "landfill", weight_kg: 125.5 }),
        ],
        pagination: {
          page: 1,
          perPage: 10,
          total: 1,
          totalPages: 1,
          hasNext: false,
          hasPrevious: false,
        },
      }),
    );
  });
});

describe("waste list pagination", () => {
  it("returns at most 50 disposals per page when only page is sent", async () => {
    await db.WasteDisposal.bulkCreate(
      Array.from({ length: 54 }, () => ({
        disposal_date: new Date("2026-02-01T10:00:00Z"),
        disposal_type: "landfill",
        weight_kg: 10,
        created_by: 1,
      })),
    );
    const list = async (query) => {
      const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };
      await listWaste({ query, user: { id: 1, role: "admin" } }, res);
      return res.json.mock.calls[0][0];
    };

    const firstPage = await list({ page: "1" });
    expect(firstPage.data).toHaveLength(50);
    expect(firstPage.pagination).toEqual({
      page: 1,
      perPage: 50,
      total: 55,
      totalPages: 2,
      hasNext: true,
      hasPrevious: false,
    });

    const secondPage = await list({ page: "2" });
    expect(secondPage.data).toHaveLength(5);
    expect(secondPage.pagination).toEqual(
      expect.objectContaining({ page: 2, perPage: 50, hasNext: false, hasPrevious: true }),
    );
  });
});

import { beforeAll, afterAll, jest, expect } from "@jest/globals";
import db from "../../src/models/index";
import { now } from "../../src/utils/dates";
import {
  dashboardStats,
  dashboardActivities,
  dashboardCharts,
  dashboardStoreStats,
} from "../../src/v1/controllers/dashboard";
const {
  LabeledItem,
  SalesTransaction,
  Donation,
  CollectionSchedule,
  Category,
  User,
  CollectionPoint,
  Recyclery,
  CashSession,
} = db;

beforeAll(async () => {
  await db.sequelize.sync({ force: true });
  await User.create({
    email: "employee@test.com",
    username: "testemployee",
    role: "employee",
  });
  await Recyclery.create({
    name: "Recyclerie Test Orgelet",
    address: "123 Rue de la Recyclerie",
    phone: "+33 1 23 45 67 89",
    email: "recyclery.orgelet@test.com",
    city: "Orgelet",
    postal_code: "39270",
    is_active: true,
  });
  await Category.create({ name: "Électronique" });
  await CollectionPoint.create({
    name: "Point de collecte Centre-ville",
    address: "45 Avenue Principale",
    city: "Orgelet",
    postal_code: "39270",
  });
});

afterAll(async () => {
  // Global teardown handles database cleanup
});

describe("dashboard controller functions", () => {
  it("should get dashboard stats", async () => {
    const req = {
      query: {},
      user: { id: 1, role: "admin" },
    };

    const res = {
      json: jest.fn(),
    };

    await dashboardStats(req, res);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        data: expect.objectContaining({
          totalItems: 0,
          availableItems: 0,
          soldThisMonth: 0,
          totalRevenue: 0,
          pendingDonations: 0,
          scheduledCollections: 0,
          // counts distinct category_id of available items, not the Category table
          categoriesCount: 0,
          usersCount: 1,
          lastMonthRevenue: 0,
          lastMonthSales: 0,
          thisMonthRevenue: 0,
          thisMonthSales: 0,
        }),
      }),
    );
  });

  it("should get dashboard activities", async () => {
    const req = {
      query: {},
      user: { id: 1, role: "admin" },
    };

    const res = {
      json: jest.fn(),
    };

    await dashboardActivities(req, res);

    // no sold item, donation or collection task is seeded
    expect(res.json).toHaveBeenCalledWith({ success: true, data: [] });
  });

  it("should get dashboard charts data", async () => {
    const req = {
      query: {},
      user: { id: 1, role: "admin" },
    };

    const res = {
      json: jest.fn(),
    };

    await dashboardCharts(req, res);

    expect(res.json).toHaveBeenCalledWith({
      success: true,
      data: {
        sales: [0, 0, 0, 0, 0, 0, 0],
        revenue: [0, 0, 0, 0, 0, 0, 0],
        labels: Array.from({ length: 7 }, (_, i) =>
          now()
            .subtract(6 - i, "day")
            .format("DD MMM"),
        ),
      },
    });
  });

  it("should get dashboard store stats", async () => {
    const req = {
      query: {},
      user: { id: 1, role: "admin" },
    };

    const res = {
      json: jest.fn(),
    };

    await dashboardStoreStats(req, res);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        data: [
          expect.objectContaining({
            id: 1,
            name: "Recyclerie Test Orgelet",
            address: "123 Rue de la Recyclerie",
            email: "recyclery.orgelet@test.com",
            stats: expect.objectContaining({
              currentMonth: expect.objectContaining({
                transactions: 0,
                revenue: 0,
                sessions: 0,
                // 0 / 0 in getMonthTransactions: a store with no sale gets NaN
                averageTransaction: NaN,
              }),
              items: { available: 0, sold: 0 },
              growth: { revenue: 0 },
            }),
          }),
        ],
      }),
    );
  });
});

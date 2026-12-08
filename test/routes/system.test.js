import {
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import { getJwtSecret } from "../../src/config/jwt";
import { errorHandler } from "../../src/middlewares/errorHandler";
import db from "../../src/models/index";
import logger from "../../src/services/logger";
import { SQLITE_SIZE_SQL } from "../../src/services/systemDatabase";
import { router } from "../../src/v1/routes/index";
import { createUser } from "../models/helpers";

// The whole v1 router, so the request goes through authentication and the
// per-role permission check like in production.
const app = express();
app.use(express.json());
app.use("/api", router);
app.use(errorHandler);

const tokens = {};

beforeAll(async () => {
  for (const role of ["admin", "manager", "employee"]) {
    const user = await createUser({ role });
    tokens[role] = jwt.sign({ id: user.id }, getJwtSecret());
  }
});

const asRole = (req, role) =>
  req.set("Authorization", `Bearer ${tokens[role]}`);

afterEach(() => {
  jest.restoreAllMocks();
});

describe("GET /api/system/database", () => {
  it("gives a manager the database type, version and sizes", async () => {
    const res = await asRole(
      request(app).get("/api/system/database"),
      "manager",
    );

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: {
        dialect: "sqlite",
        version: expect.stringMatching(/^\d+(\.\d+)+$/),
        usedBytes: expect.any(Number),
        diskBytes: expect.any(Number),
      },
    });
    const { usedBytes, diskBytes } = res.body.data;
    expect(usedBytes).toBeGreaterThan(0);
    expect(usedBytes).toBeLessThanOrEqual(diskBytes);
  });

  it("still answers with the type and version when the size query fails", async () => {
    const realQuery = db.sequelize.query.bind(db.sequelize);
    jest
      .spyOn(db.sequelize, "query")
      .mockImplementation((sql, options) =>
        sql === SQLITE_SIZE_SQL
          ? Promise.reject(new Error("disk I/O error"))
          : realQuery(sql, options),
      );
    const logError = jest
      .spyOn(logger, "error")
      .mockImplementation(() => logger);

    const res = await asRole(
      request(app).get("/api/system/database"),
      "manager",
    );

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      dialect: "sqlite",
      version: expect.stringMatching(/^\d+(\.\d+)+$/),
      usedBytes: null,
      diskBytes: null,
    });
    expect(logError).toHaveBeenCalledWith(
      "Could not read the sqlite database size:",
      expect.objectContaining({ message: "disk I/O error" }),
    );
  });

  it("gives an admin the database type and version", async () => {
    const res = await asRole(request(app).get("/api/system/database"), "admin");

    expect(res.status).toBe(200);
    expect(res.body.data.dialect).toBe("sqlite");
  });

  it("refuses a user with the employee role", async () => {
    const res = await asRole(
      request(app).get("/api/system/database"),
      "employee",
    );

    expect(res.status).toBe(403);
  });

  it("refuses a request without a token", async () => {
    const res = await request(app).get("/api/system/database");

    expect(res.status).toBe(401);
  });

  it("refuses writes, even from an admin", async () => {
    const res = await asRole(
      request(app).post("/api/system/database"),
      "admin",
    );

    expect(res.status).toBe(403);
  });
});

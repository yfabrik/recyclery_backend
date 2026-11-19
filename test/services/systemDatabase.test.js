import { afterEach, describe, expect, it, jest } from "@jest/globals";
import logger from "../../src/services/logger";
import {
  MARIADB_SIZE_SQL,
  SQLITE_SIZE_SQL,
  cleanDatabaseVersion,
  readSystemDatabase,
} from "../../src/services/systemDatabase";

const SIZE_SQL = { mariadb: MARIADB_SIZE_SQL, sqlite: SQLITE_SIZE_SQL };

// `sizeRow` is what the dialect's size query returns, or an error it throws.
const fakeSequelize = (
  dialect,
  version,
  sizeRow = { used_bytes: 1024, disk_bytes: 4096 },
) => ({
  getDialect: () => dialect,
  databaseVersion: async () => version,
  query: async (sql) => {
    if (sql !== SIZE_SQL[dialect]) throw new Error(`Unexpected query: ${sql}`);
    if (sizeRow instanceof Error) throw sizeRow;
    return sizeRow;
  },
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("cleanDatabaseVersion", () => {
  it("drops the MariaDB vendor suffix", () => {
    expect(cleanDatabaseVersion("11.4.13-MariaDB-ubu2404")).toBe("11.4.13");
  });

  it("leaves an already clean version alone", () => {
    expect(cleanDatabaseVersion("3.44.2")).toBe("3.44.2");
  });
});

describe("readSystemDatabase", () => {
  it("reads MariaDB with a clean version and its sizes", async () => {
    await expect(
      readSystemDatabase(
        fakeSequelize("mariadb", "11.4.13-MariaDB-ubu2404", {
          used_bytes: 18979226,
          disk_bytes: 34708275,
        }),
      ),
    ).resolves.toEqual({
      dialect: "mariadb",
      version: "11.4.13",
      usedBytes: 18979226,
      diskBytes: 34708275,
    });
  });

  it("reads SQLite as is, with its sizes", async () => {
    await expect(
      readSystemDatabase(
        fakeSequelize("sqlite", "3.44.2", {
          used_bytes: 7766016,
          disk_bytes: 8912896,
        }),
      ),
    ).resolves.toEqual({
      dialect: "sqlite",
      version: "3.44.2",
      usedBytes: 7766016,
      diskBytes: 8912896,
    });
  });

  it("turns sizes the driver returns as strings into numbers", async () => {
    await expect(
      readSystemDatabase(
        fakeSequelize("mariadb", "11.4.13", {
          used_bytes: "18979226",
          disk_bytes: "34708275",
        }),
      ),
    ).resolves.toMatchObject({ usedBytes: 18979226, diskBytes: 34708275 });
  });

  it("logs a failed size query and still answers with the type and version", async () => {
    const logError = jest
      .spyOn(logger, "error")
      .mockImplementation(() => logger);

    await expect(
      readSystemDatabase(
        fakeSequelize("mariadb", "11.4.13", new Error("Access denied")),
      ),
    ).resolves.toEqual({
      dialect: "mariadb",
      version: "11.4.13",
      usedBytes: null,
      diskBytes: null,
    });
    expect(logError).toHaveBeenCalledTimes(1);
  });

  it("gives no sizes when the size query does not return byte counts", async () => {
    jest.spyOn(logger, "error").mockImplementation(() => logger);

    await expect(
      readSystemDatabase(
        fakeSequelize("sqlite", "3.44.2", {
          used_bytes: null,
          disk_bytes: 4096,
        }),
      ),
    ).resolves.toMatchObject({ usedBytes: null, diskBytes: null });
  });

  it("fails on a database the API does not run on", async () => {
    await expect(
      readSystemDatabase(fakeSequelize("postgres", "16.2")),
    ).rejects.toThrow("postgres");
  });

  it("fails when the version cannot be read", async () => {
    await expect(
      readSystemDatabase(fakeSequelize("sqlite", "")),
    ).rejects.toThrow();
  });
});

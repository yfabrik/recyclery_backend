import { describe, expect, it } from "@jest/globals";
import {
  cleanDatabaseVersion,
  readSystemDatabase,
} from "../../src/services/systemDatabase";

const fakeSequelize = (dialect, version) => ({
  getDialect: () => dialect,
  databaseVersion: async () => version,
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
  it("reads MariaDB with a clean version", async () => {
    await expect(
      readSystemDatabase(fakeSequelize("mariadb", "11.4.13-MariaDB-ubu2404")),
    ).resolves.toEqual({ dialect: "mariadb", version: "11.4.13" });
  });

  it("reads SQLite as is", async () => {
    await expect(
      readSystemDatabase(fakeSequelize("sqlite", "3.44.2")),
    ).resolves.toEqual({ dialect: "sqlite", version: "3.44.2" });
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

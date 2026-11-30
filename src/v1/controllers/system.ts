import type { Request, Response } from "express";
import type { SystemDatabaseResponse } from "@recyclerie/api/responses/system";
import { apiData } from "@recyclerie/api/types/response";
import db from "../../models/index.js";
import { readSystemDatabase } from "../../services/systemDatabase.js";

/** `GET /system/database` */
export const databaseInfo = async (_req: Request, res: Response) => {
  res.json(
    apiData(
      await readSystemDatabase(db.sequelize),
    ) satisfies SystemDatabaseResponse,
  );
};

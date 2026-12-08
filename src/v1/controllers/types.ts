import type { Request } from "express";
import type { Models } from "../../models/db-types.js";

export type RequestWithUser = Request & { user: NonNullable<Models["User"]> };

import { Router } from "express";
import { asyncHandler } from "../../middlewares/asyncHandler.js";
import { databaseInfo } from "../controllers/system.js";

export const router = Router();

// Type, version et taille (utilisée et sur disque) de la base de données (page Paramètres)
router.get("/database", asyncHandler(databaseInfo));

import { Router } from "express";
import { asyncHandler } from "../../middlewares/asyncHandler.js";
import {
  createArrival,
  deleteArrival,
  detailArrival,
  listArrivals,
  statsByCategories,
  statsSummary,
  updateArrival,
} from "../controllers/arrivals.js";
import { labelArrival } from "../controllers/items.js";

export const router = Router();

// Obtenir tous les arrivages
router.get("/", asyncHandler(listArrivals));

// Obtenir un arrivage spécifique
router.get("/:id", asyncHandler(detailArrival));

// Créer un nouvel arrivage
router.post("/", asyncHandler(createArrival));

// Mettre à jour un arrivage
router.put("/:id", asyncHandler(updateArrival));

// Supprimer un arrivage
router.delete("/:id", asyncHandler(deleteArrival));

// Étiqueter un arrivage en entier. Not POST /items with an arrival_id: the
// server splits the Arrival's weight among the items (the body has no weight)
// and refuses (409) an Arrival that is already labelled. See
// docs/adr/0002-optional-arrival-link-on-labeled-items.md.
router.post("/:id/labeled-items", asyncHandler(labelArrival));

// Obtenir les statistiques des arrivages
router.get("/stats/summary", asyncHandler(statsSummary));

// Obtenir les arrivages par catégorie
router.get("/stats/by-category", asyncHandler(statsByCategories));

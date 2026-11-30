import { Router } from "express";
import { asyncHandler } from "../../middlewares/asyncHandler.js";

import {
  // createAvoir,
  createRefund,
  createTransaction,
  getTransaction,
  listRefunds,
  listTransactions,
  removeTransaction,
  transactionsHistoryStats,
  transactionsStats,
  transactionStatsPostalCode,
  updateTransaction,
} from "../controllers/salesTransactions.js";
import { router as analyticsRouter } from "./salesAnalytics.js";

export const router = Router();

// GET - Statistiques de vente (page Suivi des Ventes), avant /:id
router.use("/analytics", analyticsRouter);

// GET - Récupérer les statistiques de résumé
router.get("/stats/summary", asyncHandler(transactionsStats));

// GET - Répartition de l'historique (mêmes filtres que GET /), par type et par moyen de paiement
router.get("/stats/history", asyncHandler(transactionsHistoryStats));

// GET - Récupérer les statistiques par codes postaux
router.get("/stats/postal-codes", asyncHandler(transactionStatsPostalCode));

// GET - Récupérer les transactions
router.get("/", asyncHandler(listTransactions));

// GET - Récupérer les transactions
router.get("/:id", asyncHandler(getTransaction));

// POST - Créer une nouvelle transaction (version simplifiée)
router.post("/", asyncHandler(createTransaction));

// POST - Créer un remboursement
router.post("/:id/refunds", asyncHandler(createRefund));

// GET - Récupérer les remboursements d'une transaction
router.get("/:id/refunds", asyncHandler(listRefunds));

// POST - Créer un avoir (credit note)
// router.post("/credit-note", asyncHandler(createAvoir));

router.put("/:id",asyncHandler(updateTransaction))

router.delete("/:id",asyncHandler(removeTransaction))
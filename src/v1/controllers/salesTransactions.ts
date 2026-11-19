import createHttpError from "http-errors";
import {
  col,
  fn,
  literal,
  Op,
  type Includeable,
  type Transaction,
} from "sequelize";
import z from "zod";

import type {
  CreateRefundResponse,
  CreateSalesTransactionResponse,
  DeleteSalesTransactionResponse,
  DetailSalesTransactionResponse,
  GiftCardSummaryDto,
  ListRefundsResponse,
  ListSalesTransactionsResponse,
  PostalCodeStatsResponse,
  SalesHistoryBreakdownRowDto,
  SalesHistoryStatsResponse,
  SalesTransactionStatsResponse,
  UpdateSalesTransactionResponse,
} from "@recyclerie/api/responses/salesTransactions";
import { SALES_PAYMENT_METHODS, TRANSACTION_TYPES } from "@recyclerie/api/enums";
import {
  refundDataSchema,
  saleTransactionBaseSchema,
  transactionListFilterSchema,
  transactionStatsFilterSchema,
  type TransactionListFilter,
} from "@recyclerie/api/schemas/salesTransactions";
import {
  apiCreated,
  apiData,
  apiMessage,
  apiPaginated,
} from "@recyclerie/api/types/response";
import type { Request, Response } from "express";
import { logAction } from "../../services/auditLog.js";
import {
  chargeGiftCard,
  findGiftCardByCode,
  issueGiftCard,
  recreditGiftCard,
} from "../../services/giftCards.js";
import {
  buildPaginationMeta,
  buildUnpaginatedMeta,
  parsePaginationQuery,
} from "../../services/pagination.js";
import { findByPkOrThrow } from "../../services/sequelize.js";
import { idSchema } from "../../services/zod.js";

import db from "../../models/index.js";

import {  getCartLinePrice, getCartTotal, getCartTotalWithGlobalPromotion, isAmountEqual, roundCurrency, type CartLine } from "@recyclerie/api/domain/cart";
import { formatWhereDateRange } from "../../helpers.js";
import { toGiftCardSummaryFromFields } from "../../mappers/giftCards.js";
import {
  toPostalCodeStatsDto,
  toSalesTransactionDto,
  toSalesTransactionStatsDto,
  type PostalCodeStatsRow,
} from "../../mappers/salesTransactions.js";
import type { Models } from "../../models/db-types.js";
import TransactionGlobalPromotion from "../../models/transactionGlobalPromotion.js";
import { type ModelWhere, type RequestWithUser } from "./types.js";
const {
  CashSession,
  CashRegister,
  Recyclery,
  User,
  TransactionPayment,
  LabeledItem,
  SalesTransaction,
  TransactionItem,
  Category,
  GiftCard,
} = db;


const dataSchema = saleTransactionBaseSchema.superRefine((data, ctx) => {
  //ensure valid promotion values
  if (data.global_promotion && !data.global_promotion_type) {
    ctx.addIssue({
      code: "custom",
      message: "global_promotion_type est requis",
    });
  }
  if (data.global_promotion_type && data.global_promotion) {
    if (
      data.global_promotion_type === "percent" &&
      data.global_promotion > 100
    )
      ctx.addIssue({
        code: "custom",
        message: "La promotion globale doit être entre 0 et 100",
      });
  }

  //ensure valid total amomunt
  const cartTotal = getCartTotal(data.items as CartLine[]);
  if (!isAmountEqual(cartTotal, data.total_amount_before_promotion))
    ctx.addIssue({
      code: "custom",
      message: "le total avant promo n'est pas correct comparé au items",
    });

  const globalPromotion = data.global_promotion ? { value: data.global_promotion, type: data.global_promotion_type ?? "percent" } : undefined;
  const totalAmount = getCartTotalWithGlobalPromotion(data.items as CartLine[], globalPromotion);

  if (!isAmountEqual(totalAmount, data.total_amount))
    ctx.addIssue({
      code: "custom",
      message: "le total n'est pas correct",
    });

  const totalPayments = (data.payments ?? []).reduce(
    (acc, p) => acc + roundCurrency(p.amount),
    0,
  );
  if (!isAmountEqual(totalPayments, data.payment_amount)) {
    ctx.addIssue({
      code: "custom",
      message: "la somme des paiements doit etre egale au total",
    });

  }
  if (data.total_amount > totalPayments) {
    ctx.addIssue({
      code: "custom",
      message: "la somme des paiements doit etre au moins egale au total",
    });
  }
});

export type Data = z.infer<typeof dataSchema>;//TODO not good

/**
 * Turns the `available` item with this barcode (its zero-padded id) into
 * `sold` in one conditional update, so two Sales racing for the same item
 * can't both take it.
 * @returns the item's id.
 * @throws 404 when no item has this barcode, 400 when it is no longer `available`.
 */
async function markLabeledItemSold(
  barcode: string,
  transaction: Transaction,
): Promise<number> {
  const itemId = +barcode;
  const [affectedRows] = await LabeledItem.update(
    { status: "sold" },
    { where: { id: itemId, status: "available" }, transaction },
  );
  if (affectedRows === 1) return itemId;
  await findByPkOrThrow(LabeledItem, itemId, "item not found", { transaction });
  throw new createHttpError.BadRequest(`Article non disponible : ${barcode}`);
}

/**
 * What a caller adds to one join of `transactionListScope`: the columns it
 * selects (all by default, `[]` for none) and optional joins under it.
 */
type ScopeJoin = { attributes?: []; include?: Includeable[] };

/**
 * Which transactions `GET /sales-transactions` lists for `filter`: the `where`
 * on the transaction, and the inner join through its cash session to the cash
 * register, which holds the store. `GET /sales-transactions/stats/history`
 * builds its scope here too, so the history's breakdown counts exactly the
 * listed rows. No `status` rule: the history lists every transaction.
 *
 * `session` and `register` add to those two joins. What they join under them
 * must be optional, so it never changes which rows are in scope.
 */
const transactionListScope = (
  filter: TransactionListFilter,
  { session = {}, register = {} }: { session?: ScopeJoin; register?: ScopeJoin },
): { where: ModelWhere<typeof SalesTransaction>; include: Includeable[] } => {
  const where: ModelWhere<typeof SalesTransaction> = {};
  if (filter.transaction_number) where.id = Number(filter.transaction_number);
  const dateRange = formatWhereDateRange(filter.date_from, filter.date_to);
  if (dateRange) where.createdAt = dateRange;
  if (filter.session) where.cash_session_id = filter.session;
  if (filter.payment_method) where.payment_method = filter.payment_method;
  if (filter.type) where.transactionType = filter.type;

  const whereStore: ModelWhere<typeof CashRegister> = {};
  if (filter.store_id) whereStore.recyclery_id = filter.store_id;

  const include: Includeable[] = [
    {
      ...session,
      model: CashSession,
      required: true,
      include: [
        { ...register, model: CashRegister, where: whereStore, required: true },
        ...(session.include ?? []),
      ],
    },
  ];
  return { where, include };
};

export const listTransactions = async (req: Request, res: Response) => {
  const filter = transactionListFilterSchema.parse(req.query);
  const pagination = parsePaginationQuery(req.query);

  // A listed row shows its session's cashier and its register's store.
  const { where, include } = transactionListScope(filter, {
    session: { include: [{ model: User }] },
    register: { include: [{ model: Recyclery }] },
  });
  include.push({
    model: TransactionGlobalPromotion,
    as: "globalPromotions",
  });
  if (filter.include.includes("payments"))
    include.push({
      model: TransactionPayment,
      as: "payments",
    });
  if (filter.include.includes("refund")) {
    const insideInclude: Includeable[] = [];
    if (filter.include.includes("items"))
      insideInclude.push({
        model: LabeledItem,
        as: "items",
      });

    include.push({
      model: SalesTransaction,
      as: "refunds",
      include: insideInclude,
    });
  }
  if (filter.include.includes("items"))
    include.push({
      model: LabeledItem,
      as: "items",
    });

  const transactions = await SalesTransaction.findAndCountAll({
    where,
    include,
    order: [["createdAt", "DESC"]],
    ...(pagination.paginated
      ? { limit: pagination.limit, offset: pagination.offset }
      : {}),
    distinct: true,
    col: "id",
  });

  res.json(
    apiPaginated(
      transactions.rows.map(toSalesTransactionDto),
      pagination.paginated
        ? buildPaginationMeta(
          pagination.page,
          pagination.perPage,
          transactions.count,
        )
        : buildUnpaginatedMeta(transactions.count),
    ) satisfies ListSalesTransactionsResponse,
  );
};

/** One `(transactionType, payment_method)` group of the listed transactions. */
const historyStatsRowSchema = z.object({
  transactionType: z.enum(TRANSACTION_TYPES),
  payment_method: z.enum(SALES_PAYMENT_METHODS),
  count: z.coerce.number(),
  /** Sum of `total_amount` as stored, so Refunds positive. MariaDB sends DECIMAL sums as strings. */
  amount: z.coerce.number(),
});
type HistoryStatsRow = z.infer<typeof historyStatsRowSchema>;

/**
 * Folds the groups by `keyOf`: count, and amount with Refunds negative.
 * Only keys that occur, by count (largest first), ties in `keyOrder`.
 */
const toHistoryBreakdown = <K extends string>(
  rows: HistoryStatsRow[],
  keyOf: (row: HistoryStatsRow) => K,
  keyOrder: readonly K[],
): SalesHistoryBreakdownRowDto<K>[] => {
  const totalsByKey = new Map<K, { count: number; amount: number }>();
  for (const row of rows) {
    const key = keyOf(row);
    const totals = totalsByKey.get(key) ?? { count: 0, amount: 0 };
    totals.count += row.count;
    totals.amount += row.transactionType === "refund" ? -row.amount : row.amount;
    totalsByKey.set(key, totals);
  }
  return [...totalsByKey]
    .map(([key, { count, amount }]) => ({ key, count, amount: roundCurrency(amount) }))
    .sort(
      (a, b) =>
        b.count - a.count || keyOrder.indexOf(a.key) - keyOrder.indexOf(b.key),
    );
};

/**
 * `GET /sales-transactions/stats/history`: the transactions the list shows for
 * the same query, by transaction type and by payment method. `include`, `page`
 * and `perPage` are ignored.
 */
export const transactionsHistoryStats = async (req: Request, res: Response) => {
  const filter = transactionListFilterSchema.parse(req.query);
  // Grouped: the joins only narrow the rows, they select no column.
  const { where, include } = transactionListScope(filter, {
    session: { attributes: [] },
    register: { attributes: [] },
  });

  const rows = z.array(historyStatsRowSchema).parse(
    await SalesTransaction.findAll({
      attributes: [
        "transactionType",
        "payment_method",
        [fn("COUNT", col("SalesTransaction.id")), "count"],
        [fn("SUM", col("SalesTransaction.total_amount")), "amount"],
      ],
      where,
      include,
      group: [
        col("SalesTransaction.transactionType"),
        col("SalesTransaction.payment_method"),
      ],
      raw: true,
    }),
  );

  res.json(
    apiData({
      by_transaction_type: toHistoryBreakdown(
        rows,
        (row) => row.transactionType,
        TRANSACTION_TYPES,
      ),
      by_payment_method: toHistoryBreakdown(
        rows,
        (row) => row.payment_method,
        SALES_PAYMENT_METHODS,
      ),
    }) satisfies SalesHistoryStatsResponse,
  );
};

export const getTransaction = async (req: Request, res: Response) => {
  const id = idSchema().parse(req.params.id);
  const transaction = await findByPkOrThrow(
    SalesTransaction,
    id,
    "transaction non trouvée",
    {
      include: [
        {
          model: LabeledItem,
          as: "items",
          include: [
            { model: Category, as: "category" },
            { model: Category, as: "subcategory" },
          ],
        },
        { model: TransactionPayment, as: "payments" },
        {
          model: CashSession,
          include: [
            {
              model: CashRegister,
              include: [{ model: Recyclery }],
            },
            {
              model: User,
            },
          ],
        },
        {
          model: User,
        },
        { model: GiftCard, as: "giftCards" },
        {
          model: SalesTransaction,
          as: "refunds",
          include: [
            { model: LabeledItem, as: "items" },
            { model: TransactionPayment, as: "payments" },
          ],
        },
        { model: TransactionGlobalPromotion, as: "globalPromotions" },
      ],
    },
  );
  res.json(
    apiData(toSalesTransactionDto(transaction)) satisfies DetailSalesTransactionResponse,
  );
};

export const createTransaction = async (
  req: RequestWithUser,
  res: Response,
) => {
  const data = dataSchema.parse(req.body);
  // validateSaleAmounts(data);
  const payments =data.payments ??[]
  const session = await findByPkOrThrow(
    CashSession,
    data.cash_session_id, //TODO utiliser req.user ?? pour trouver sa caisse ouverte, + safe ?
    "session non trouvé",
  );
  if (session.status !== "open") {
    throw new createHttpError.BadRequest("session fermée ou invalide");
  }

  const result = await db.sequelize.transaction(async (t) => {
    const storedMethod =
      payments && payments.length === 1 ? payments[0]!.method : "mixed";

    const sale = await session.createSalesTransaction(
      {
        total_amount_before_promotion: data.total_amount_before_promotion,
        total_amount: data.total_amount,
        payment_method: storedMethod,
        payment_amount: data.payment_amount,
        customer_postal_code: data?.customer_postal_code || null,
        transactionType: "sell",
        // change_amount: data.change_amount,
        // global_promotion: data.global_promotion ?? null,
        // global_promotion_type: data.global_promotion_type ?? null,
      },
      { transaction: t },
    );
    //TODO can we do in the above with through:{}
    if (data.global_promotion) {
      await sale.createGlobalPromotion(
        {
          value: data.global_promotion,
          type: data.global_promotion_type ?? "percent",
        },
        { transaction: t },
      );
    }
    for await (const item of data.items) {
      if (isNaN(+item.barcode)) {
        await sale.createItem(
          {
            category_id: item.category_id,
            subcategory_id: item.subcategory_id,
            price: item.price,
            weight: item.weight,
            // name: item.name,
            status: "sold",
            // sold_at: new Date(),
            created_by: req.user.id,
          },
          {
            through: {
              name: item.name,
              price: item.price,
              quantity: item.quantity,
              promotionValue: item.promotion,
              bundleQuantity: item.bundleQuantity,
              bundlePrice: item.bundlePrice,
            },
            transaction: t,
          },
        );
      } else {
        const itemId = await markLabeledItemSold(item.barcode, t);
        await sale.addItem(itemId, {
          through: {
            name: item.name,
            price: item.price,
            quantity: item.quantity,
            promotionValue: item.promotion,
            bundleQuantity: item.bundleQuantity,
            bundlePrice: item.bundlePrice,
          },
          transaction: t,
        }); //TODO can it auto update item ?
      }
    }

    for await (const payment of payments.filter(
      (p) => p.method === "giftcard",
    )) {
      const giftCardCode = payment.gift_card_code;
      // if (!giftCardCode) {
      //   throw new createHttpError.BadRequest(
      //     "gift_card_code est requis pour un paiement giftcard",
      //   );
      // }
      const giftCard = await findGiftCardByCode(giftCardCode, {
        transaction: t,
      });
      if (!giftCard) {
        throw new createHttpError.NotFound("gift card introuvable");
      }

      //TODO one of the 2 should trigger the other one
      await chargeGiftCard({
        giftCardId: giftCard.id,
        salesTransactionId: sale.id,
        amount: payment.amount,
        createdBy: req.user.id,
        metadata: { source: "sale_payment" },
        transaction: t,
      });
      await TransactionPayment.create(
        {
          sales_transaction_id: sale.id,
          method: "giftcard",
          amount: payment.amount,
          gift_card_id: giftCard.id,
          metadata: { gift_card_code: giftCardCode }, //TODO source sale payment + user in meta ?BAD
        },
        { transaction: t },
      );
    }

    for await (const payment of payments.filter(
      (p) => p.method !== "giftcard",
    )) {
      await TransactionPayment.create(
        {
          sales_transaction_id: sale.id,
          method: payment.method,
          amount: payment.amount,
        },
        { transaction: t },
      );
    }

    await sale.reload({
      include: [
        {
          model: TransactionGlobalPromotion,
          as: "globalPromotions",
        },
        {
          model: LabeledItem,
          as: "items",
        },
        {
          model: TransactionPayment,
          as: "payments",
        },
      ],
      transaction: t,
    });
    return sale;
  });

  logAction("sales", "sale.created", {
    saleId: result.id,
    total_amount: result.total_amount,
    cash_session_id: result.cash_session_id,
    payment_method: result.payment_method,
    itemCount: result.items?.length ?? data.items.length,
    userId: req.user.id,
  });
  // Example response:
  // {
  //   "success": true,
  //   "data": {
  //     "id": 123,
  //     "message": "Transaction creee avec succes",
  //     "sale": { "...": "..." },
  //     "payments": [
  //       { "method": "giftcard", "amount": 20, "gift_card_code": "GC00000001" },
  //       { "method": "card", "amount": 5 }
  //     ]
  //   }
  // }
  res.json(
    apiCreated(
      {
        id: result.id,
        transaction: toSalesTransactionDto(result),
      },
      { message: "Transaction créée avec succès" },
    ) satisfies CreateSalesTransactionResponse,
  );
};

export const createRefund = async (req: RequestWithUser, res: Response) => {
  const id = idSchema().parse(req.params.id);
  const user = req.user;
  const cashSessions = await user.getCashSessions({ where: { status: "open" } });
  if (cashSessions.length === 0) {
    throw new createHttpError.BadRequest("aucune caisse ouverte trouvée");
  }
  const cashSession = cashSessions[0]!;

  const parent = await findByPkOrThrow(
    SalesTransaction,
    id,
    "transaction parent pas trouvé",
    {
      include: [
        {
          model: SalesTransaction,
          as: "refunds",
          required: false,
          include: [{ model: LabeledItem, as: "items" }],
        },
        { model: LabeledItem, as: "items" },
        { model: TransactionGlobalPromotion, as: "globalPromotions" },
      ],
    },
  );
  const parentRefunds = parent.refunds ?? [];
  const parentItems = parent.items ?? [];
  const parentBeforePromotion = Number(parent.total_amount_before_promotion);
  const parentPromoValue =
    parentBeforePromotion - Number(parent.total_amount);

  const data = refundDataSchema.parse(req.body);//TODO mettre plus pour throw early
  data.refund_method = data.payment_method;//TODO useless ?

  const refunded = data.items
    .map((item) => {
      const alreadyRefunded = parentRefunds.reduce((prev, current) => {
        const items = current.items?.filter((i) => i.id == +item.barcode);
        prev +=
          items?.reduce((p, v) => (p += v.TransactionItem?.quantity ?? 0), 0) ||
          0;
        return prev;
      }, 0);
      //test que le compte d'object deborde pas
      const c = parentItems.find((i) => i.id === +item.barcode);
      if (!c)
        throw new createHttpError.NotFound("item non trouvé dans la vente");
      if (!c.TransactionItem)
        throw new createHttpError.InternalServerError(
          "transaction item relation manquante",
        );
      const soldQty = c.TransactionItem.quantity;

      if (soldQty - alreadyRefunded < 0 || item.quantity > soldQty) {
        throw new createHttpError.BadRequest(
          "peut pas rembourser plus d'objects que vendu",
        );
      }
      const toRefundquantity = item.quantity - alreadyRefunded;
      if (toRefundquantity <= 0) {
        throw new createHttpError.BadRequest(
          "peut pas rembourser moins d'objects que vendu",
        );
      }

      // Cart-line delta keeps bundle pricing correct on partial refunds
      // (average unit price would over/under-refund lots).
      const lineAttrs: CartLine = {
        price: Number(c.TransactionItem.price),
        quantity: soldQty,
        promotion: Number(c.TransactionItem.promotionValue ?? 0),
        bundleQuantity: c.TransactionItem.bundleQuantity ?? null,
        bundlePrice:
          c.TransactionItem.bundlePrice != null
            ? Number(c.TransactionItem.bundlePrice)
            : null,
      };
      const qtyBefore = soldQty - alreadyRefunded;
      const qtyAfter = soldQty - item.quantity;
      const lineGrossRefund =
        getCartLinePrice({ ...lineAttrs, quantity: qtyBefore }) -
        getCartLinePrice({ ...lineAttrs, quantity: qtyAfter });
      const promoShare =
        parentBeforePromotion > 0
          ? parentPromoValue * (lineGrossRefund / parentBeforePromotion)
          : 0;
      const toRefundNow = lineGrossRefund - promoShare;

      const alreadyRefundedPrice = parentRefunds.reduce((prev, current) => {
        const items = current.items?.filter((i) => i.barcode == item.barcode);
        prev +=
          items?.reduce(
            (p, v) => (p += v.TransactionItem?.total_price ?? 0),
            0,
          ) || 0;
        return prev;
      }, 0);

      return {
        ...item,
        alreadyRefunded,
        alreadyRefundedPrice,
        toRefundNow,
      };
    })
    .filter((item) => item.quantity != item.alreadyRefunded);

  // const refundAmount = data.items.map((item) => {
  //   const totalRefund =
  //     getCartLinePrice(item) -
  //     (refunded.find((i) => i.barcode === item.barcode)?.alreadyRefundedPrice ||
  //       0);
  //   return {
  //     ...item,
  //     totalRefund,
  //   };
  // });

  const result = await db.sequelize.transaction(async (t) => {
    let refundGiftCard: null | (GiftCardSummaryDto & {
      type: "recredit_existing" | "issued_new";
      initial_value?: number;
      current_balance?: number;
    }) = null;

    const total_amount = refunded.reduce(
      (prev, current) => (prev += current.toRefundNow),
      0,
    );

    const refund = await SalesTransaction.create(
      {
        transactionType: "refund",
        created_by: req.user.id,
        cash_session_id: cashSession.id,
        total_amount_before_promotion: total_amount,
        total_amount: total_amount,
        payment_method: data.payment_method,
        payment_amount: refunded.reduce(
          (prev, current) => (prev += current.toRefundNow),
          0,
        ),
        transactionId: id,
      },
      { transaction: t },
    );
    for await (const item of refunded) {
      const i = await findByPkOrThrow(
        LabeledItem,
        +item.barcode,
        "item non trouvé",
      );
      await refund.addItem(i, {
        through: {
          name: item.name,
          price: item.price,
          quantity: item.quantity - (item.alreadyRefunded ?? 0),
          promotionValue: item.promotion,
          bundleQuantity: item.bundleQuantity,
          bundlePrice: item.bundlePrice,
        },
        transaction: t,
      });
    }
    if (data.payment_method === "giftcard") {
      const giftCardCode = data.gift_card_code;
      const refundAmount = Number(refund.total_amount || 0);
      if (giftCardCode) {
        const giftCard = await findGiftCardByCode(giftCardCode, {
          transaction: t,
        });
        if (!giftCard) {
          throw new createHttpError.NotFound("gift card introuvable");
        }

        await recreditGiftCard({
          giftCardId: giftCard.id,
          salesTransactionId: refund.id,
          amount: refundAmount,
          createdBy: req.user.id,
          metadata: { source: "refund_recredit", parentTransactionId: id },
          transaction: t,
        });

        await TransactionPayment.create(
          {
            sales_transaction_id: refund.id,
            method: "giftcard",
            amount: refundAmount,
            gift_card_id: giftCard.id,
            metadata: {
              source: "refund_recredit",
              gift_card_code: giftCardCode,
              parentTransactionId: id,
            },
          },
          { transaction: t },
        );

        refundGiftCard = {
          id: giftCard.id,
          code: giftCard.code,
          status: giftCard.status,
          type: "recredit_existing",
        };
      } else {
        // Refund -> Gift card (create a new card when no code is provided)
        const giftCard = await issueGiftCard({
          initialValue: refundAmount,
          issuedRefundTransactionId: refund.id,
          createdBy: req.user.id,
          metadata: { source: "refund_issue", parentTransactionId: id },
          // expiresAt: null,
          transaction: t,
        });

        await TransactionPayment.create(
          {
            sales_transaction_id: refund.id,
            method: "giftcard",
            amount: refundAmount,
            gift_card_id: giftCard.id,
            metadata: {
              source: "refund_issue",
              gift_card_code: giftCard.code,
              parentTransactionId: id,
            },
          },
          { transaction: t },
        );

        refundGiftCard = {
          id: giftCard.id,
          code: giftCard.code,
          status: giftCard.status,
          initial_value: +giftCard.initial_value,
          type: "issued_new",
        };
      }
    } else {
      await TransactionPayment.create(
        {
          sales_transaction_id: refund.id,
          method: data.payment_method,
          amount: Number(refund.total_amount || 0),
          metadata: { source: "refund_payment" },
        },
        { transaction: t },
      );
    }
    return { refund, giftCard: refundGiftCard };
  });

  logAction("refunds", "refund.created", {
    refundId: result.refund.id,
    parentTransactionId: id,
    total_amount: result.refund.total_amount,
    cash_session_id: result.refund.cash_session_id,
    payment_method: result.refund.payment_method,
    userId: req.user.id,
  });
  // Example response:
  // {
  //   "success": true,
  //   "message": "Remboursement cree avec succes",
  //   "refund": { "...": "..." }
  // }
  res.status(201).json(
    apiCreated(
      {
        refund: toSalesTransactionDto(result.refund),
        ...(result.giftCard
          ? {
            giftCard: toGiftCardSummaryFromFields(result.giftCard),
          }
          : {}),
      },
      { message: "Remboursement créé avec succès" },
    ) satisfies CreateRefundResponse,
  );
};

export const listRefunds = async (req: Request, res: Response) => {
  const id = idSchema().parse(req.params.id);
  const refunds = await findByPkOrThrow(
    SalesTransaction,
    id,
    "transaction non trouvée",
    {
      include: [
        {
          model: SalesTransaction,
          as: "refunds",
          required: false,
          include: [
            { model: LabeledItem, as: "items" },
            { model: TransactionPayment, as: "payments" },
            {
              model: CashSession, include: [
                {
                  model: CashRegister,
                  include: [{ model: Recyclery }]
                },
                { model: User },
              ]
            },
          ],
        },

      ],
    },
  );

  res.json(
    apiData({
      refunds: (refunds.refunds ?? []).map(toSalesTransactionDto),
      parent: toSalesTransactionDto(refunds),
    }) satisfies ListRefundsResponse,
  );
};

export const transactionsStats = async (req: Request, res: Response) => {
  const filter = transactionStatsFilterSchema.parse(req.query);

  const include: Includeable[] = [];
  if (filter.store_id) {
    include.push({
      model: CashSession,
      required: true,
      attributes: [],
      include: [
        {
          model: CashRegister,
          where: { recyclery_id: filter.store_id },
          required: true,
          attributes: [],
        },
      ],
    });
  }
  const where: ModelWhere<typeof SalesTransaction> = {};
  const { date_from, date_to } = filter;
  const dateRange = formatWhereDateRange(date_from, date_to);
  if (dateRange) where.createdAt = dateRange;

  // Subquery for total refunded amounts per transaction
  // const refundSubquery = literal(`(
  //     SELECT
  //       SUM(CASE WHEN refund_type IN ('full', 'partial') THEN refund_amount ELSE 0 END)
  //     FROM refunds AS r
  //     WHERE r.transaction_id = SalesTransaction.id
  //       AND r.status = 'completed'
  //   )`);

  // Fetch global stats
  type StatsRow = {
    total_sales_before_refunds: number | string;
    average_transaction: number | string;
    sessions_count: number | string;
  };
  // type PaymentMethodRow = {
  //   payment_method: Models["SalesTransaction"]["payment_method"];
  //   total: number | string;
  //   count: number | string;
  // };
  type ByDayRow = {
    date: string;
    transaction_count: number | string;
    total_amount: number | string;
  };
  type ByCategoryRow = {
    total_quantity: number | string;
    total_price_sum: number | string;
    category_id: number | string | null;
    category_name: string | null;
  };

  const { count, rows } = (await SalesTransaction.findAndCountAll({
    attributes: [
      [
        fn("COALESCE", fn("SUM", col("total_amount")), 0),
        "total_sales_before_refunds",
      ],
      [
        fn("COALESCE", fn("AVG", col("total_amount")), 0),
        "average_transaction",
      ],
      [fn("COUNT", fn("DISTINCT", col("cash_session_id"))), "sessions_count"],
      // [
      //   fn(
      //     "SUM",
      //     literal(`CASE WHEN payment_method = 'cash' THEN 1 ELSE 0 END`),
      //   ),
      //   "cash",
      // ],
      // [
      //   fn(
      //     "SUM",
      //     literal(`CASE WHEN payment_method = 'card' THEN 1 ELSE 0 END`),
      //   ),
      //   "card",
      // ],
    ],
    where,
    include,
    raw: true,
  })) as unknown as { count: number; rows: StatsRow[] };
  // const stats = rows[0].get({ plain: true });
  const statsRow = rows[0] ?? {
    total_sales_before_refunds: 0,
    average_transaction: 0,
    sessions_count: 0,
  };
  // const methods = (await SalesTransaction.findAll({
  //   attributes: [
  //     "payment_method",
  //     [fn("SUM", col("total_amount")), "total"],
  //     [fn("COUNT", col("payment_method")), "count"],
  //   ],
  //   where,
  //   include,
  //   group: ["payment_method"],
  //   raw: true,
  // })) as unknown as PaymentMethodRow[];
  type PaymentMethodRow = {
    payment_method: Models["TransactionPayment"]["method"];
    total: number | string;
    count: number | string;
  };
  const methods = (await TransactionPayment.findAll({
    attributes: [
      ["method", "payment_method"],//TODO alias not safe
      [fn("SUM", col("amount")), "total"],
      [fn("COUNT", col("method")), "count"],
    ],

    include: [
      {
        model: SalesTransaction,
        where,
        include,
        required: true,
        attributes: [],
      },
    ],
    group: ["method"],
    raw: true,
  })) as unknown as PaymentMethodRow[];

  // Stats grouped per day: transaction count and total amount
  const byDay = (await SalesTransaction.findAll({
    attributes: [
      [fn("DATE", col("SalesTransaction.createdAt")), "date"],
      [fn("COUNT", col("SalesTransaction.id")), "transaction_count"],
      [
        fn("COALESCE", fn("SUM", col("SalesTransaction.total_amount")), 0),
        "total_amount",
      ],
    ],
    where,
    include,
    group: [fn("DATE", col("SalesTransaction.createdAt"))],
    order: [[col("date"), "ASC"]],
    raw: true,
  })) as unknown as ByDayRow[];

  // Stats grouped by category: sum of quantity and sum of total_price from transaction items
  // total_price is virtual in TransactionItem (price*extraItems*(1-promo) + (bundlePrice|price)*bundles*(1-promo))
  const totalPriceExpr = literal(`(
    (TransactionItem.price * (CASE WHEN TransactionItem.bundleQuantity IS NOT NULL AND TransactionItem.bundleQuantity != 0 THEN TransactionItem.quantity % TransactionItem.bundleQuantity ELSE TransactionItem.quantity END) * (1 - COALESCE(TransactionItem.promotionValue, 0) / 100.0))
    + (COALESCE(TransactionItem.bundlePrice, TransactionItem.price) * (CASE WHEN TransactionItem.bundleQuantity IS NOT NULL AND TransactionItem.bundleQuantity != 0 THEN FLOOR(TransactionItem.quantity / TransactionItem.bundleQuantity) ELSE 0 END) * (1 - COALESCE(TransactionItem.promotionValue, 0) / 100.0))
  )`);
  const byCategory = (await TransactionItem.findAll({
    attributes: [
      [fn("SUM", col("TransactionItem.quantity")), "total_quantity"],
      [fn("COALESCE", fn("SUM", totalPriceExpr), 0), "total_price_sum"],
      [col("LabeledItem.category_id"), "category_id"],
      [col("LabeledItem.category.name"), "category_name"],
    ],
    include: [
      {
        model: SalesTransaction,
        where,
        include,
        required: true,
        attributes: [],
      },
      {
        model: LabeledItem,
        required: true,
        attributes: [],
        include: [
          {
            model: Category,
            as: "category",
            required: false,
            attributes: [],
          },
        ],
      },
    ],
    group: [col("LabeledItem.category_id"), col("LabeledItem.category.name")],
    raw: true,
  })) as unknown as ByCategoryRow[];

  // const stats = await SalesTransaction.findAll({
  //   attributes: [
  //     [fn("COUNT", col("id")), "total_transactions"],
  //     [
  //       fn("COALESCE", fn("SUM", col("total_amount")), 0),
  //       "total_sales_before_refunds",
  //     ],
  //     [
  //       literal(
  //         "COALESCE(SUM(total_amount) - COALESCE(SUM((" +
  //           refundSubquery.val +
  //           ")), 0), 0)",
  //       ),
  //       "total_sales",
  //     ],
  //     [
  //       fn("COALESCE", fn("AVG", col("total_amount")), 0),
  //       "average_transaction",
  //     ],
  //     [fn("COUNT", fn("DISTINCT", col("cash_session_id"))), "sessions_count"],
  //     [
  //       fn("COALESCE", fn("SUM", literal(refundSubquery.val)), 0),
  //       "total_refunded",
  //     ],
  //   ],
  //   where,
  //   raw: true,
  // });
  res.json(
    apiData(
      toSalesTransactionStatsDto({
        total_transactions: count,
        total_sales: statsRow.total_sales_before_refunds,
        total_sales_before_refunds: statsRow.total_sales_before_refunds,
        average_transaction: statsRow.average_transaction,
        sessions_count: statsRow.sessions_count,
        total_refunded: 0,
        payment_methods: methods ?? [],
        by_day: byDay,
        by_category: byCategory,
      }),
    ) satisfies SalesTransactionStatsResponse,
  );
};

export const transactionStatsPostalCode = async (
  req: Request,
  res: Response,
) => {
  const filter = transactionStatsFilterSchema.parse(req.query);
  const { store_id, date_from, date_to } = filter;

  const where: ModelWhere<typeof SalesTransaction> = {};
  const include: Includeable[] = [];
  // include.push({ model: LabeledItem, as: "items" })
  where.customer_postal_code = { [Op.ne]: null };
  if (store_id) //where.store_id = store_id;
  {
    include.push({
      model: CashSession,
      include: [{ model: CashRegister, where: { recyclery_id: store_id } }],
    });
  }

  const dateRange = formatWhereDateRange(date_from, date_to);
  if (dateRange) where.createdAt = dateRange;

  const postalStats = (await SalesTransaction.findAll({
    where,
    include,
    attributes: [
      [fn("COUNT", col("SalesTransaction.id")), "transaction_count"],
      [
        fn("COALESCE", fn("AVG", col("total_amount")), 0),
        "average_transaction",
      ],
      [fn("COALESCE", fn("SUM", col("total_amount")), 0), "total_sales"],
      "customer_postal_code",
    ],
    group: ["customer_postal_code"],
    order: [["total_sales", "DESC"]],
    raw: true,
  })) as unknown as PostalCodeStatsRow[];
  res.json(
    apiData(
      postalStats.map((row) => toPostalCodeStatsDto(row)),
    ) satisfies PostalCodeStatsResponse,
  );
};

export const updateTransaction = async (
  req: RequestWithUser,
  res: Response,
) => {
  const id = idSchema().parse(req.params.id);
  const data = dataSchema.parse(req.body);
  // validateSaleAmounts(data);

  //1 check received data
  //2 find transaction
  //3 refuse refund type
  //4 refuse if transaction already refunded

  //5 compare new vs old datas
  //5.1 remove payments that are in old data but not in new data
  //5.2 add payments that are in new data but not in old data
  //5.3 update payments giftcard that are in old data and new data

  //6 update items
  //6.1 remove items that are in old data but not in new data
  //6.2 add items that are in new data but not in old data
  //6.3 update items quantity

  //7 update transaction


  const transaction = await findByPkOrThrow(
    SalesTransaction,
    id,
    "transaction non trouvé",
    {
      include: [
        {
          model: CashSession,
          where: {
            status: "open",
            user_id: req.user.id,
          },
        },
        { model: TransactionPayment, as: "payments" },
        { model: LabeledItem, as: "items" },
        { model: TransactionGlobalPromotion, as: "globalPromotions" },
        { model: SalesTransaction, as: "refunds" },
      ],
    },
  );
  if (transaction.transactionType != "sell")
    throw new createHttpError.BadRequest("pas fait pour les refunds");
  if ((transaction.refunds?.length ?? 0) > 0)
    throw new createHttpError.Conflict(
      "transaction contiens des refunds, impossible de modifier",
    ); //TODO conflict is good ?

  const result = await db.sequelize.transaction(async (t) => {
    //update payments
    const oldPayments = transaction.payments ?? [];
    const newPayments = data.payments ?? [];

    //TODO shoud do somehting for the giftcard ?? or remove create is good
    //it work with remove create giftcard payment so.....
    const edit = oldPayments.filter(
      (o) =>
        !newPayments.find((n) => o.amount == n.amount && o.method == n.method),
    );
    const edit2 = newPayments.filter(
      (o) =>
        !oldPayments.find((n) => o.amount == n.amount && o.method == n.method),
    );
    for (const e of edit) {
      //in HOOK on delete, remove giftcard transaction too
      await e.destroy({ transaction: t }); //remove les payments qui n'existent plus
    }
    for (const e of edit2) {
      //create giftcard payment
      if (e.method == "giftcard") {
        const giftCardCode = e.gift_card_code;
        // if (!giftCardCode) {
        //   throw new createHttpError.BadRequest(
        //     "gift_card_code est requis pour un paiement giftcard",
        //   );
        // }
        const giftCard = await findGiftCardByCode(giftCardCode, {
          transaction: t,
        });
        if (!giftCard) {
          throw new createHttpError.NotFound("gift card introuvable");
        }
        await chargeGiftCard({
          giftCardId: giftCard.id,
          salesTransactionId: id,
          amount: e.amount,
          createdBy: req.user.id,
          metadata: { source: "sale_payment" },
          transaction: t,
        });
      }
      const meta =
        e.method === "giftcard" ? { gift_card_code: e.gift_card_code } : {};
      const gift =
        e.method === "giftcard"
          ? await findGiftCardByCode(e.gift_card_code, { transaction: t })
          : null;
      await transaction.createPayment(
        {
          method: e.method,
          amount: e.amount,
          metadata: meta,
          gift_card_id: gift?.id ?? null,
        },
        { transaction: t },
      );
    }
    const storedMethod =
      newPayments && newPayments.length === 1
        ? (newPayments[0]?.method ?? "mixed")
        : "mixed";

    //update Promotion
    if (data.global_promotion && data.global_promotion_type) {
      if (
        transaction.globalPromotions?.length === 0 ||
        !transaction.globalPromotions
      )
        await transaction.createGlobalPromotion(
          { value: data.global_promotion, type: data.global_promotion_type },
          { transaction: t },
        );
      else
        await transaction.globalPromotions[0]?.update(
          { value: data.global_promotion, type: data.global_promotion_type },
          { transaction: t },
        );
    }

    //items
    const currentItems = data.items ?? [];
    const prevItems = transaction.items ?? [];
    //line removed
    const removed = prevItems.filter(
      (prev) => !currentItems.find((c) => c.barcode === prev.barcode),
    );
    for (const r of removed) {
      await r.TransactionItem?.destroy({ transaction: t });
    }
    //quantity changed
    for (const i of prevItems) {
      const current = currentItems.find((c) => c.barcode === i.barcode);
      if (
        current &&
        i.TransactionItem &&
        current.quantity != i.TransactionItem?.quantity
      ) {
        await i.TransactionItem.update(
          {
            quantity: current.quantity,
          },
          { transaction: t },
        );
      }
    }

    await transaction.update(
      {
        customer_postal_code: data.customer_postal_code ?? null,
        payment_method: storedMethod,
        payment_amount: newPayments.reduce(
          (prev, current) => prev + current.amount,
          0,
        ),
        total_amount: data.total_amount,
        total_amount_before_promotion: data.total_amount_before_promotion,
      },
      { transaction: t },
    );

    return await transaction.reload({
      include: [
        { model: CashSession },
        { model: TransactionPayment, as: "payments" },
        { model: LabeledItem, as: "items" },
        { model: TransactionGlobalPromotion, as: "globalPromotions" },
      ], transaction: t
    });
  });

  logAction("sales", "sale.updated", {
    saleId: result.id,
    total_amount: result.total_amount,
    userId: req.user.id,
  });
  res.json(
    apiData(toSalesTransactionDto(result), {
      message: " transaction mise à jour",
    }) satisfies UpdateSalesTransactionResponse,
  );
};

export const removeTransaction = async (
  req: RequestWithUser,
  res: Response,
) => {
  const id = idSchema().parse(req.params.id);
  //TODO send 403 if transaction exist but where fail ???
  // const toDelete = await findByPkOrThrow(
  //   SalesTransaction,
  //   id,
  //   "transaction non trouvé",
  //   {
  //     include: [
  //       {
  //         model: CashSession,
  //         where: {
  //           status: "open",
  //           user_id: req.user.id,
  //         },
  //       },
  //       { model: SalesTransaction, as: "refunds" },
  //       { model: GiftCard, as: "giftCards" },
  //     ],
  //   },
  // );

  const toDelete = await findByPkOrThrow(
    SalesTransaction,
    id,
    "transaction non trouvé",
    {
      include: [
        {
          model: CashSession,
        },
        { model: SalesTransaction, as: "refunds" },
      ],

    })
  if (toDelete.CashSession?.status != "open" || toDelete.CashSession?.user_id != req.user.id)
    throw new createHttpError.Forbidden("trop tard pour modifier")
  if (toDelete.refunds && toDelete.refunds?.length > 0)
    throw new createHttpError.Forbidden("transaction a deja ete remboursee")
  await db.sequelize.transaction(async (t) => {
    await TransactionGlobalPromotion.destroy({ where: { transaction_id: id }, transaction: t });//TODO remove after migration, fail because sqlite hasnt  ondelete cascade
    await toDelete.destroy({ transaction: t });
  });

  logAction("sales", "sale.deleted", {
    saleId: id,
    userId: req.user.id,
  });
  res.json(
    apiMessage("Transaction supprimée") satisfies DeleteSalesTransactionResponse,
  );
};

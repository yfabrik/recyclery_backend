import type { Request, Response } from "express";
import createHttpError from "http-errors";
import { ForeignKeyConstraintError, col, fn, literal } from "sequelize";
import {
  arrivalCategoryStatsFilterSchema,
  arrivalDataSchema,
  arrivalDateFilterSchema,
  arrivalFilterSchema,
  type ArrivalData,
} from "@recyclerie/api/schemas/arrivals";
import type {
  ArrivalCategoryStatsResponse,
  ArrivalStatsResponse,
  CreateArrivalResponse,
  DeleteArrivalResponse,
  DetailArrivalResponse,
  ListArrivalsResponse,
  UpdateArrivalResponse,
} from "@recyclerie/api/responses/arrivals";
import {
  apiCreated,
  apiData,
  apiMessage,
  apiPaginated,
} from "@recyclerie/api/types/response";
import { idSchema } from "@recyclerie/api/primitives/zod";

import { formatWhereDateRange } from "../../helpers.js";
import {
  buildPaginationMeta,
  buildUnpaginatedMeta,
  parsePaginationQuery,
} from "../../services/pagination.js";
import { findByPkOrThrow } from "../../services/sequelize.js";
import { IOValues } from "../../constants/categoryIO.js";
import {
  toArrivalCategoryStatsDto,
  toArrivalDto,
  toArrivalWithLabelStateDto,
  toArrivalStatsDto,
  type ArrivalCategoryStatsRow,
  type ArrivalStatsRow,
} from "../../mappers/arrivals.js";
import type { RequestWithUser } from "./types.ts";

import db from "../../models/index.js";
import type { ModelWhere } from "../../models/db-types.js";
import { logAction } from "../../services/auditLog.js";
import {
  arrivalDeleteRefusal,
  arrivalDeleteRefusalError,
} from "../../services/arrivalDeletion.js";
import {
  countLabeledItems,
  isLabelledArrival,
  labeledItemCountAttribute,
} from "../../services/labelledArrival.js";

const { Arrival, Category, CollectionPoint, User } = db;

export const listArrivals = async (req: RequestWithUser, res: Response) => {
  const { date_from, date_to, mine, created_from, created_to, ...rest } =
    arrivalFilterSchema.parse(req.query);
  const pagination = parsePaginationQuery(req.query);

  const where: ModelWhere<typeof Arrival> = { ...rest };
  const dateRange = formatWhereDateRange(date_from, date_to);
  if (dateRange) where.arrival_date = dateRange;
  const createdRange = formatWhereDateRange(created_from, created_to);
  if (createdRange) where.createdAt = createdRange;
  if (mine) where.processed_by = req.user.id;

  const whereCollectionPoint: ModelWhere<typeof CollectionPoint> = {};
  if (rest.collection_point_id && rest.source_type == "point") {
    whereCollectionPoint.id = rest.collection_point_id;
  }

  const arrivals = await Arrival.findAndCountAll({
    where,
    attributes: { include: [[labeledItemCountAttribute, "labeled_item_count"]] },
    include: [
      { model: Category, as: "categorie" },
      { model: Category, as: "subcategorie" },
      { model: User },
      { model: CollectionPoint, where: whereCollectionPoint, required: false },
    ],
    order: [["createdAt", "DESC"]],
    ...(pagination.paginated
      ? { limit: pagination.limit, offset: pagination.offset }
      : {}),
  });

  const now = new Date();
  res.json(
    apiPaginated(
      arrivals.rows.map((arrival) => {
        const labeledItemCount = Number(arrival.get("labeled_item_count"));
        const refusal = arrivalDeleteRefusal(arrival, req.user, labeledItemCount, now);
        return toArrivalWithLabelStateDto(arrival, labeledItemCount, refusal === null);
      }),
      pagination.paginated
        ? buildPaginationMeta(pagination.page, pagination.perPage, arrivals.count)
        : buildUnpaginatedMeta(arrivals.count),
    ) satisfies ListArrivalsResponse,
  );
};

export const detailArrival = async (req: RequestWithUser, res: Response) => {
  const id = idSchema().parse(req.params.id);
  const arrival = await findByPkOrThrow(Arrival, id, "Arrivage non trouvé", {
    include: [
      { model: Category, as: "categorie" },
      { model: Category, as: "subcategorie" },
      { model: User },
      { model: CollectionPoint },
    ],
  });
  res.json(
    apiData(toArrivalDto(arrival)) satisfies DetailArrivalResponse,
  );
};

const normalizeArrivalPayload = async (data: ArrivalData) => {
  const category = await findByPkOrThrow(
    Category,
    data.category_id,
    "Catégorie non trouvée",
    {
      include: [
        {
          model: Category,
          as: "subcategories",
          required: false,
          where: { IO: literal(`subcategories.IO & ${IOValues.IN} != 0`) },
        },
      ],
    },
  );
  if((category.IO &IOValues.IN) == 0) {
    throw new createHttpError.BadRequest(
      "Catégorie non trouvée",
    );
  }
  const subCount = category.subcategories?.length ?? 0;
  if (subCount > 0 && !data.subcategory_id) {
    throw new createHttpError.BadRequest(
      "sous-catégorie requise pour cette catégorie",
    );
  }
  if (data.subcategory_id) {
    const subCategory = category.subcategories?.find((sub) => sub.id === data.subcategory_id);
    if (!subCategory) {
      throw new createHttpError.BadRequest(
        "Sous-catégorie non trouvée",
      );
    }
  }

  if (data.source_type === "point") {
    await findByPkOrThrow(
      CollectionPoint,
      data.collection_point_id!,
      "Point de collecte non trouvé",
    );
    return data;
  }

  return {
    ...data,
    collection_point_id: null,
    collection_point_name: null,//TODO needed ??
    collection_point_address: null,//TODO needed ??
  };
};

export const createArrival = async (req: RequestWithUser, res: Response) => {
  const data = await normalizeArrivalPayload(arrivalDataSchema.parse(req.body));
  const arrival = await Arrival.create({
    ...data,
    processed_by: req.user.id,
  });
  logAction("arrivals", "arrival.created", {
    arrivalId: arrival.id,
    weight: arrival.weight,
    source_type: arrival.source_type,
    userId: req.user.id,
    username: req.user.username,
  });
  res.status(201).json(
    apiCreated(toArrivalDto(arrival), {
      message: "Arrivage créé avec succès",
    }) satisfies CreateArrivalResponse,
  );
};

export const updateArrival = async (req: RequestWithUser, res: Response) => {
  const id = idSchema().parse(req.params.id);
  const data = await normalizeArrivalPayload(arrivalDataSchema.parse(req.body));

  // The weight of a Labelled arrival was split among its Labeled items. The
  // Arrival row is locked like in labelArrival, so a weight change cannot
  // slip in while the Arrival is being labelled.
  const arrival = await db.sequelize.transaction(async (transaction) => {
    const arrival = await findByPkOrThrow(Arrival, id, "Arrivage non trouvé", {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (
      data.weight !== Number(arrival.weight) &&
      isLabelledArrival(await countLabeledItems(arrival.id, transaction))
    ) {
      throw new createHttpError.Conflict(
        "Arrivage étiqueté : son poids ne peut plus changer",
      );
    }
    return arrival.update({ ...data }, { transaction });
  });

  logAction("arrivals", "arrival.updated", {
    arrivalId: arrival.id,
    userId: req.user.id,
  });
  res.json(
    apiMessage("Arrivage mis à jour avec succès") satisfies UpdateArrivalResponse,
  );
};

export const deleteArrival = async (req: RequestWithUser, res: Response) => {
  const id = idSchema().parse(req.params.id);
  const arrival = await findByPkOrThrow(Arrival, id, "Arrivage non trouvé");
  const refusal = arrivalDeleteRefusal(
    arrival,
    req.user,
    await countLabeledItems(arrival.id),
    new Date(),
  );
  if (refusal) throw arrivalDeleteRefusalError(refusal);
  try {
    await arrival.destroy();
  } catch (error) {
    // Labelled between the count and the delete: the ON DELETE RESTRICT caught it.
    if (error instanceof ForeignKeyConstraintError) {
      throw arrivalDeleteRefusalError("labelled");
    }
    throw error;
  }
  logAction("arrivals", "arrival.deleted", {
    arrivalId: arrival.id,
    userId: req.user.id,
  });
  res.json(
    apiMessage("Arrivage supprimé avec succès") satisfies DeleteArrivalResponse,
  );
};

export const statsSummary = async (req: RequestWithUser, res: Response) => {
  const data = arrivalDateFilterSchema.parse(req.query);

  const where: ModelWhere<typeof Arrival> = {};
  const dateRange = formatWhereDateRange(data.date_from, data.date_to);
  if (dateRange) where.arrival_date = dateRange;

  const stats = await Arrival.findOne({
    attributes: [
      [fn("COUNT", col("*")), "total_arrivals"],
      [fn("SUM", col("weight")), "total_weight"],
      [
        fn(
          "COUNT",
          literal("CASE WHEN source_type = 'collection_point' THEN 1 END"),
        ),
        "from_collection_points",
      ],
      [
        fn("COUNT", literal("CASE WHEN volunteer_donation = 1 THEN 1 END")),
        "volunteer_donations",
      ],
      [
        fn("COUNT", literal("CASE WHEN house_clearance = 1 THEN 1 END")),
        "house_clearances",
      ],
      [
        fn("COUNT", literal("CASE WHEN status = 'received' THEN 1 END")),
        "pending_processing",
      ],
      [
        fn("COUNT", literal("CASE WHEN status = 'processed' THEN 1 END")),
        "processed",
      ],
    ],
    where,
    raw: true,
  });

  res.json(
    apiData(toArrivalStatsDto(stats as ArrivalStatsRow | null)) satisfies ArrivalStatsResponse,
  );
};

export const statsByCategories = async (req: Request, res: Response) => {
  const { date_from, date_to, category_id, source_type, collection_point_id } =
    arrivalCategoryStatsFilterSchema.parse(req.query);

  const where: ModelWhere<typeof Arrival> = {};
  const dateRange = formatWhereDateRange(date_from, date_to);
  if (dateRange) where.arrival_date = dateRange;
  if (category_id) where.category_id = category_id;
  if (source_type) where.source_type = source_type;
  if (source_type === "point" && collection_point_id) {
    where.collection_point_id = collection_point_id;
  }

  const stats = await Arrival.findAll({
    attributes: [
      [fn("COUNT", col("Arrival.id")), "count"],
      [fn("SUM", col("Arrival.weight")), "total_weight"],
    ],
    include: [
      {
        model: Category,
        as: "categorie",
        attributes: ["id", "name", "description", "icon", "parent_id"],
      },
    ],
    where,
    group: [col("categorie.id")],
    order: [[col("categorie.name"), "ASC"]],
  });

  res.json(
    apiData(
      stats.map((row) =>
        toArrivalCategoryStatsDto(
          row.get({ plain: true }) as ArrivalCategoryStatsRow,
        ),
      ),
    ) satisfies ArrivalCategoryStatsResponse,
  );
};

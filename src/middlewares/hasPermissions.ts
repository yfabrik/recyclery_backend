import type { RequestHandler } from "express";
import createHttpError from "http-errors";
import type { RequestWithUser } from "../v1/controllers/types.js";

const modulePerms = () => ({
  read: true,
  write: true,
  update: true,
  delete: true,
});

const readOnlyPerms = () => ({
  read: true,
  write: false,
  update: false,
  delete: false,
});

const noPerms = () => ({
  read: false,
  write: false,
  update: false,
  delete: false,
});

const PERMISSIONS = {
  employee: {
    auth: modulePerms(),
    recycleries: readOnlyPerms(),
    users: noPerms(),
    donations: modulePerms(),
    collections: modulePerms(),
    sales: modulePerms(),
    categories: readOnlyPerms(),
    "collection-points": readOnlyPerms(),
    "collection-schedules": noPerms(),
    arrivals: modulePerms(),
    "labeled-items": modulePerms(),
    stores: readOnlyPerms(),
    "cash-sessions": modulePerms(),
    "cash-registers": modulePerms(),
    "sales-transactions": modulePerms(),
    refunds: modulePerms(),
    "eco-organisms": readOnlyPerms(),
    "waste-disposals": modulePerms(),
    dashboard: readOnlyPerms(),
    tasks: noPerms(),
    planning: noPerms(),
    "store-hours": noPerms(),
    "store-locations": modulePerms(),
    "collection-point-presence": noPerms(),
    "employee-stores": noPerms(),
    "employee-workdays": noPerms(),
    employees: noPerms(),
    promotions: readOnlyPerms(),
    skills: modulePerms(),
    "gift-cards": modulePerms(),
    "vacations": noPerms(),
    system: noPerms(),
  },
  manager: {
    recycleries: modulePerms(),
    users: modulePerms(),
    donations: modulePerms(),
    collections: modulePerms(),
    sales: modulePerms(),
    categories: modulePerms(),
    "collection-points": modulePerms(),
    "collection-schedules": modulePerms(),
    arrivals: modulePerms(),
    "labeled-items": modulePerms(),
    stores: modulePerms(),
    "cash-sessions": modulePerms(),
    "cash-registers": modulePerms(),
    "sales-transactions": modulePerms(),
    refunds: modulePerms(),
    "eco-organisms": modulePerms(),
    "waste-disposals": modulePerms(),
    dashboard: modulePerms(),
    tasks: modulePerms(),
    planning: modulePerms(),
    "store-hours": modulePerms(),
    "store-locations": modulePerms(),
    "collection-point-presence": modulePerms(),
    "employee-stores": modulePerms(),
    "employee-workdays": modulePerms(),
    employees: modulePerms(),
    promotions: modulePerms(),
    skills: modulePerms(),
    "gift-cards": modulePerms(),
    "vacations": modulePerms(),
    system: readOnlyPerms(),
  },
  admin: {
    recycleries: modulePerms(),
    users: modulePerms(),
    donations: modulePerms(),
    collections: modulePerms(),
    sales: modulePerms(),
    categories: modulePerms(),
    "collection-points": modulePerms(),
    "collection-schedules": modulePerms(),
    arrivals: modulePerms(),
    "labeled-items": modulePerms(),
    stores: modulePerms(),
    "cash-sessions": modulePerms(),
    "cash-registers": modulePerms(),
    "sales-transactions": modulePerms(),
    refunds: modulePerms(),
    "eco-organisms": modulePerms(),
    "waste-disposals": modulePerms(),
    dashboard: modulePerms(),
    tasks: modulePerms(),
    planning: modulePerms(),
    "store-hours": modulePerms(),
    "store-locations": modulePerms(),
    "collection-point-presence": modulePerms(),
    "employee-stores": modulePerms(),
    "employee-workdays": modulePerms(),
    employees: modulePerms(),
    promotions: modulePerms(),
    skills: modulePerms(),
    "gift-cards": modulePerms(),
    "vacations": modulePerms(),
    system: readOnlyPerms(),
  },
};

type UserRole = keyof typeof PERMISSIONS;
type PermissionMethod = keyof ReturnType<typeof modulePerms>;

export const hasPermissions: RequestHandler = (req, _res, next) => {
  const requestWithUser = req as RequestWithUser;
  const user = requestWithUser.user;
  const module = req.originalUrl
    .split("/")[2]!
    .split("?")[0] as keyof (typeof PERMISSIONS)["admin"];

  if (!user) throw new createHttpError.Unauthorized("user not found");
  let method: PermissionMethod;
  switch (req.method) {
    case "GET":
      method = "read";
      break;
    case "POST":
      method = "write";
      break;
    case "PUT":
      method = "update";
      break;
    case "PATCH":
      method = "update";
      break;
    case "DELETE":
      method = "delete";
      break;
    default:
      throw new Error("request method unknown");
  }
  if (!(user.role in PERMISSIONS))
    throw new createHttpError.Forbidden("user role is invalid");

  const role = user.role as UserRole;

  if (!PERMISSIONS[role][module]?.[method])
    throw new createHttpError.Forbidden("user dont have rights");

  next();
};

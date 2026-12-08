///////////////////////////
//prevent circular dependency
///////////////////////////
import type { CategoryRefDto } from "@recyclerie/api/responses/categories";
import type {
  CashRegisterRefDto,
  CashRegisterSessionRefDto,
} from "@recyclerie/api/responses/cashRegister";
import type { CashSessionRefDto } from "@recyclerie/api";
import type { EcoOrganismRefDto } from "@recyclerie/api/responses/ecoOrganism";
import type { RecycleryRefDto } from "@recyclerie/api/responses/recycleries";
import type { UserRefDto } from "@recyclerie/api/responses/users";

import type Category from "../models/category.js";
import type CashRegister from "../models/cashregister.js";
import type CashSession from "../models/cashsession.js";
import type EcoOrganism from "../models/ecoorganism.js";
import type Recyclery from "../models/recyclery.js";
import type User from "../models/user.js";
import { asEmail, asPhone } from "./brands.js";
import { requireUserId, toIsoDateTime } from "./serialize.js";
import type { MapperInput, OptionalMapperInput } from "./types.js";

type CategoryRefInput = OptionalMapperInput<Category> & {
  subcategories?: Array<MapperInput<Category>>;
};

export const toCategoryRef = (
  value: OptionalMapperInput<Category>,
): CategoryRefDto | undefined => {
  if (value == null || typeof value.id !== "number") return undefined;
  return {
    id: value.id,
    name: String(value.name ?? ""),
    description: value.description ?? null,
    icon: value.icon ?? null,
    parent_id: value.parent_id ?? null,
  } satisfies CategoryRefDto;
};

export const toCategoryRefWithSubcategories = (
  value: CategoryRefInput,
): (CategoryRefDto & { subcategories?: CategoryRefDto[] }) | undefined => {
  const ref = toCategoryRef(value);
  if (!ref || !Array.isArray(value?.subcategories)) {
    return ref;
  }

  const subcategories = value.subcategories
    .map((sub) => toCategoryRef(sub))
    .filter((sub): sub is CategoryRefDto => sub != null);

  return subcategories.length > 0 ? { ...ref, subcategories } : ref;
};

export const toEcoOrganismRef = (
  value: OptionalMapperInput<EcoOrganism>,
): EcoOrganismRefDto | undefined => {
  if (value == null || typeof value.id !== "number") return undefined;
  return {
    id: value.id,
    name: String(value.name ?? ""),
    description: value.description ?? null,
    contact_email: asEmail(value.contact_email),
    contact_phone: asPhone(value.contact_phone),
    is_active: value.is_active,
  } satisfies EcoOrganismRefDto;
};

export const toUserRef = (
  value: OptionalMapperInput<User>,
): UserRefDto | undefined => {
  if (value == null || typeof value.id !== "number") return undefined;
  return {
    id: value.id,
    username: value.username,
    email: asEmail(value.email),
    role: value.role,
  } satisfies UserRefDto;
};

export const toRecycleryRef = (
  value: OptionalMapperInput<Recyclery>,
): RecycleryRefDto | undefined => {
  if (value == null || typeof value.id !== "number") return undefined;
  return {
    id: value.id,
    name: String(value.name ?? ""),
    city: value.city ?? null,
    is_active: value.is_active,
  } satisfies RecycleryRefDto;
};

type CashRegisterRefInput = MapperInput<CashRegister> & {
  Recyclery?: MapperInput<Recyclery> | null;
};

/** Base register fields only (nested under recyclery). */
export const toCashRegisterBaseRefDto = (
  model: CashRegisterRefInput,
): CashRegisterRefDto =>
  ({
    id: model.id,
    name: model.name,
    is_active: model.is_active,
    recyclery_id: model.recyclery_id,
  }) satisfies CashRegisterRefDto;

/** Register ref with optional store, used when nested under a cash session. */
export const toCashRegisterRefDto = (
  model: CashRegisterRefInput,
): CashRegisterSessionRefDto =>
  ({
    ...toCashRegisterBaseRefDto(model),
    Recyclery: toRecycleryRef(model.Recyclery) ?? null,
  }) satisfies CashRegisterSessionRefDto;

export const toCashSessionRef = (
  value: MapperInput<CashSession>,
): CashSessionRefDto | undefined => {
  if (typeof value.id !== "number") return undefined;
  //FIXME: FIx user_id in db
  // Legacy rows may have null user_id (column still allowNull); DTO requires non-null.
  if (value.user_id == null) return undefined;
  return {
    id: value.id,
    opening_amount: value.opening_amount,
    closing_amount: value.closing_amount,
    expected_amount: value.expected_amount,
    status: value.status,
    notes: value.notes,
    closed_at: value.closed_at ? toIsoDateTime(value.closed_at) : null,
    cash_register_id: value.cash_register_id,
    user_id: requireUserId(value.user_id),
    createdAt: toIsoDateTime(value.createdAt),
    updatedAt: toIsoDateTime(value.updatedAt),
  } satisfies CashSessionRefDto;
};

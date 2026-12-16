import type {
  AuthUserDto,
  ProfileUserDto,
} from "@recyclerie/api/responses/auth";

import type Recyclery from "../models/recyclery.js";
import type User from "../models/user.js";
import { asEmail, asPhone } from "./brands.js";
import { toRecycleryRef } from "./refs.js";
import { toIsoDateTime } from "./serialize.js";
import type { MapperInput } from "./types.js";

const toAuthUserDto =(model: MapperInput<User>): AuthUserDto =>
  ({
    id: model.id,
    username: model.username,
    email: asEmail(model.email),
    role: model.role,
    phone: asPhone(model.phone),
  }) satisfies AuthUserDto;

export const toProfileUserDto = (
  model: MapperInput<User>,
  managedStores: Array<MapperInput<Recyclery>>,
): ProfileUserDto =>
  ({
    ...toAuthUserDto(model),
    createdAt: toIsoDateTime(model.createdAt),
    last_login: model.last_login ? toIsoDateTime(model.last_login) : null,
    managedStores: managedStores.flatMap((store) => toRecycleryRef(store) ?? []),
  }) satisfies ProfileUserDto;

export const toAuthUserDtoFromFields = (fields: {
  id: number;
  username: string;
  email: string;
  role: AuthUserDto["role"];
  phone?: string | null;
}): AuthUserDto =>
  ({
    id: fields.id,
    username: fields.username,
    email: asEmail(fields.email),
    role: fields.role,
    phone: asPhone(fields.phone),
  }) satisfies AuthUserDto;

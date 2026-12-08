import db from "../models/index.js";
import type { Models } from "../models/db-types.js";

const { CashSession, User } = db;

export type UserWithSeveralOpenCashSessions = {
  user_id: Models["User"]["id"];
  username: string | null;
  sessions: {
    id: Models["CashSession"]["id"];
    cash_register_id: Models["CashSession"]["cash_register_id"];
    opening_amount: number;
    createdAt: Date;
  }[];
};

/**
 * Users that hold more than one open Cash session, each with those sessions
 * oldest first. A User should have at most one: the migration that enforces it
 * refuses to run while any of these remain, and a person decides which to close.
 */
export const findUsersWithSeveralOpenCashSessions = async (): Promise<
  UserWithSeveralOpenCashSessions[]
> => {
  const open = await CashSession.findAll({
    where: { status: "open" },
    include: [{ model: User, attributes: ["id", "username"] }],
    order: [
      ["createdAt", "ASC"],
      ["id", "ASC"],
    ],
  });

  const byUser = new Map<number, UserWithSeveralOpenCashSessions>();
  for (const session of open) {
    const entry = byUser.get(session.user_id) ?? {
      user_id: session.user_id,
      username: session.User?.username ?? null,
      sessions: [],
    };
    entry.sessions.push({
      id: session.id,
      cash_register_id: session.cash_register_id,
      opening_amount: Number(session.opening_amount),
      createdAt: session.createdAt,
    });
    byUser.set(session.user_id, entry);
  }

  return [...byUser.values()].filter((entry) => entry.sessions.length > 1);
};

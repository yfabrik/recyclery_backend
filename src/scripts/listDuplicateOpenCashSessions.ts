/**
 * Lists the Users that hold several open Cash sessions. Read-only.
 *
 * Run before the "one open Cash session per User" migration, which refuses to
 * run while any exist:
 *   npx tsx src/scripts/listDuplicateOpenCashSessions.ts
 *
 * Nothing is closed here: closing a Cash session settles its cash, so a person
 * decides which one stays open (close the others from the app, with the real
 * counted amount).
 */
import "dotenv/config";
import db from "../models/index.js";
import { findUsersWithSeveralOpenCashSessions } from "../services/cashSessions.js";

try {
  const users = await findUsersWithSeveralOpenCashSessions();
  if (users.length === 0) {
    console.log("No User holds several open Cash sessions.");
  }
  for (const user of users) {
    console.log(`User ${user.user_id} (${user.username ?? "?"}):`);
    for (const session of user.sessions) {
      console.log(
        `  session ${session.id}  register ${session.cash_register_id}  ` +
          `opening ${session.opening_amount}  opened ${session.createdAt.toISOString()}`,
      );
    }
  }
  process.exitCode = users.length > 0 ? 1 : 0;
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await db.sequelize.close();
}

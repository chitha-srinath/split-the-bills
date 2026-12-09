/* eslint-disable no-console -- This CLI reports seed progress and credentials. */
import { auth, authClient } from "../src/auth.js";
import { env } from "../src/config.js";
import { connectToDatabase, disconnectFromDatabase } from "../src/database.js";
import { BillModel } from "../src/models/bill.js";
import { GroupModel } from "../src/repositories/group-repository.js";
import { ProfileModel } from "../src/models/profile.js";
import {
  assertSafeSeedTarget,
  buildDemoBills,
  DEMO_ACCOUNT,
  toBillDocuments,
} from "./demo-data.js";

async function removeDemoData() {
  const database = authClient.db();
  const users = await database.collection("user").find({ email: DEMO_ACCOUNT.email }).toArray();
  const authUserIds = users.map((user) => user._id);
  const userIds = authUserIds.map(String);

  if (userIds.length > 0) {
    await Promise.all([
      database.collection("session").deleteMany({ userId: { $in: authUserIds } }),
      database.collection("account").deleteMany({ userId: { $in: authUserIds } }),
      BillModel.deleteMany({ userId: { $in: userIds } }),
      ProfileModel.deleteMany({ userId: { $in: userIds } }),
      GroupModel.deleteMany({ userId: { $in: userIds } }),
    ]);
  }
  await database.collection("user").deleteMany({ email: DEMO_ACCOUNT.email });

  return userIds;
}

async function main() {
  assertSafeSeedTarget(env, process.argv.includes("--force"));
  await connectToDatabase();
  const removedUserIds = await removeDemoData();

  if (process.argv.includes("--clear")) {
    console.log(`Cleared demo data (${removedUserIds.length} demo account(s)).`);
    return;
  }

  const result = await auth.api.signUpEmail({
    body: {
      name: DEMO_ACCOUNT.name,
      email: DEMO_ACCOUNT.email,
      password: DEMO_ACCOUNT.password,
    },
  });
  const userId = result.user.id;
  const bills = toBillDocuments(userId, buildDemoBills());

  await Promise.all([
    ProfileModel.create({
      userId,
      handle: DEMO_ACCOUNT.handle,
      defaultCurrency: "INR",
      autoSplitTaxTip: true,
    }),
    BillModel.insertMany(bills),
  ]);

  console.log(`Seeded ${bills.length} bills for ${DEMO_ACCOUNT.name}.`);
  console.log(`Login: ${DEMO_ACCOUNT.email} / ${DEMO_ACCOUNT.password}`);
}

main()
  .catch((error: unknown) => {
    console.error("Failed to seed demo data:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.allSettled([disconnectFromDatabase(), authClient.close()]);
  });

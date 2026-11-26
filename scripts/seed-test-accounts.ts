// Manual seed: npm run db:seed (the dev server also does this automatically on start).
import { seedTestAccounts, TEST_PASSWORD, DEVELOPER_LOGIN } from "../server/seedTestAccounts.js";
import { isLocalDatabase } from "../server/isLocalDatabase.js";

seedTestAccounts()
  .then((created) => {
    console.log(created ? "Seeded test accounts." : "Test accounts already exist - nothing to do.");
    console.log(`Admin, counselor and student accounts use the password: ${TEST_PASSWORD}`);
    if (isLocalDatabase()) {
      console.log(`Developer login: ${DEVELOPER_LOGIN.email} / ${DEVELOPER_LOGIN.password}`);
    }
    process.exit(0);
  })
  .catch((err) => {
    console.error("Seeding failed:", err);
    process.exit(1);
  });

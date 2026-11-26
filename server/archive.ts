// Account archive lifecycle: archive -> restore, or purge after the retention period.
//
// Archiving only flags the user record. Everything the account owns is kept so a restore
// brings it back. The email hash is cleared, which blocks login and password reset and lets
// the address be reused; restore recomputes it from the (still encrypted) email.
// Personal data is cleared only by purgeExpiredArchives().
import fs from "fs";
import path from "path";
import { and, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import {
  users, students, counselors, studentProfiles, studentUniversities, activities, tasks, documents,
  notifications, messages, plannerEvents, googleCalendarConnections, type User,
} from "@shared/schema";
import { purgeDate } from "@shared/retention";
import { db } from "./db";
import { decryptField, hashEmail } from "./encryption";
import { disconnect as disconnectGoogleCalendar } from "./googleCalendar";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const isActive = or(isNull(users.isDeleted), eq(users.isDeleted, false));

// Errors whose message is safe to show the person restoring an account.
export class ArchiveError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function markArchived(tx: Tx, userIds: string[], archivedBy: string, archivedAt: Date) {
  if (userIds.length === 0) return;
  await tx
    .update(users)
    .set({
      isDeleted: true,
      deletedAt: archivedAt,
      deletedBy: archivedBy,
      emailHash: null,
      resetToken: null,
      resetTokenExpiry: null,
      pushSubscription: null,
    })
    // Already-archived users keep their original date, so their retention period isn't extended
    .where(and(inArray(users.id, userIds), isActive));
}

export async function archiveUser(userId: string, archivedBy: string): Promise<void> {
  await db.transaction((tx) => markArchived(tx, [userId], archivedBy, new Date()));
}

async function tenantUserIds(tx: Tx, adminId: string): Promise<string[]> {
  const counselorRows = await tx.select({ id: counselors.userId }).from(counselors).where(eq(counselors.adminId, adminId));
  const studentRows = await tx.select({ id: students.userId }).from(students).where(eq(students.adminId, adminId));
  const direct = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.adminId, adminId), inArray(users.role, ["counselor", "student"])));
  return Array.from(new Set([...counselorRows, ...studentRows, ...direct].map((r) => r.id)));
}

// Archives an admin together with their counselors and students. All of them share one
// timestamp, which is how restoreAdminAccount() knows who to bring back.
export async function archiveAdmin(adminId: string, archivedBy: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [admin] = await tx.select().from(users).where(and(eq(users.id, adminId), eq(users.role, "admin"), isActive));
    if (!admin) throw new ArchiveError("Admin not found", 404);
    const ids = [adminId, ...(await tenantUserIds(tx, adminId))];
    await markArchived(tx, ids, archivedBy, new Date());
  });
}

async function emailInUse(tx: Tx, emailHash: string): Promise<boolean> {
  const [match] = await tx.select({ id: users.id }).from(users).where(eq(users.emailHash, emailHash));
  return !!match;
}

async function reactivate(tx: Tx, userId: string, email: string) {
  await tx
    .update(users)
    .set({ isDeleted: false, deletedAt: null, deletedBy: null, emailHash: hashEmail(email), updatedAt: new Date() })
    .where(eq(users.id, userId));
}

// Checks the confirmation email and reactivates one archived user.
async function restoreUser(tx: Tx, user: User, confirmationEmail: string, label: string) {
  if (!user.isDeleted) throw new ArchiveError(`This ${label} is not archived`, 400);
  if (!user.email) {
    throw new ArchiveError(`The details for this ${label} have already been cleared, so it can't be restored`, 410);
  }
  const original = decryptField(user.email).toLowerCase().trim();
  if (confirmationEmail.toLowerCase().trim() !== original) {
    throw new ArchiveError("Email does not match the original account email. Please enter the correct email address.", 400);
  }
  if (await emailInUse(tx, hashEmail(original))) {
    throw new ArchiveError("That email address is already in use by another account", 409);
  }
  await reactivate(tx, user.id, original);
}

export async function restoreAccount(userId: string, confirmationEmail: string, label: "student" | "counselor") {
  await db.transaction(async (tx) => {
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (!user) throw new ArchiveError(`The ${label} was not found`, 404);
    await restoreUser(tx, user, confirmationEmail, label);

    // A student can't stay assigned to a counselor who is still archived
    if (label === "student") {
      await tx.execute(sql`
        UPDATE ${students} SET counselor_id = NULL
        WHERE user_id = ${userId} AND counselor_id IN (
          SELECT c.id FROM ${counselors} c JOIN ${users} u ON u.id = c.user_id WHERE u.is_deleted = true
        )`);
    }
  });
}

// Restores an admin and everyone who was archived along with them. Accounts the admin had
// archived earlier stay archived. Returns how many accounts could not come back because
// their email has since been taken; those remain in the admin's archive.
export async function restoreAdminAccount(adminId: string, confirmationEmail: string) {
  return db.transaction(async (tx) => {
    const [admin] = await tx.select().from(users).where(and(eq(users.id, adminId), eq(users.role, "admin"))).for("update");
    if (!admin) throw new ArchiveError("Admin not found", 404);
    const archivedAt = admin.deletedAt;
    await restoreUser(tx, admin, confirmationEmail, "admin");

    let restored = 0;
    let skipped = 0;
    const ids = await tenantUserIds(tx, adminId);
    if (archivedAt && ids.length > 0) {
      const members = await tx.select().from(users).where(and(inArray(users.id, ids), eq(users.isDeleted, true)));
      for (const member of members) {
        if (member.deletedAt?.getTime() !== archivedAt.getTime() || !member.email) continue;
        const email = decryptField(member.email).toLowerCase().trim();
        if (await emailInUse(tx, hashEmail(email))) {
          skipped++;
          continue;
        }
        await reactivate(tx, member.id, email);
        restored++;
      }
    }
    return { restored, skipped };
  });
}

// True when an archived account (not yet purged) still holds this email.
export async function hasArchivedEmail(email: string): Promise<boolean> {
  const wanted = email.toLowerCase().trim();
  const archived = await db
    .select({ email: users.email })
    .from(users)
    .where(and(eq(users.isDeleted, true), isNotNull(users.email)));
  return archived.some((u) => {
    try {
      return decryptField(u.email!).toLowerCase().trim() === wanted;
    } catch {
      return false; // written with a different ENCRYPTION_KEY
    }
  });
}

const uploadsDir = path.resolve(process.cwd(), "uploads");

function removeUploadedFile(filePath: string) {
  const resolved = path.resolve(filePath);
  // Never delete anything outside the uploads folder, whatever the database says
  if (!resolved.startsWith(uploadsDir + path.sep)) return;
  try {
    fs.rmSync(resolved, { force: true });
  } catch (error) {
    console.error("[archive] Could not delete an uploaded file:", (error as Error).message);
  }
}

// Permanently clears one archived account. The user, student and counselor rows stay as
// anonymous placeholders so other records that point at them remain valid.
async function purgeUser(userId: string) {
  // Best effort: revoke Google access before the stored token is removed
  await disconnectGoogleCalendar(userId).catch((error) =>
    console.warn("[archive] Could not disconnect Google Calendar:", error?.message),
  );

  const files: string[] = [];
  await db.transaction(async (tx) => {
    // Re-check under a lock, in case the account was restored a moment ago
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (!user?.isDeleted) return;

    const ownStudents = await tx.select({ id: students.id }).from(students).where(eq(students.userId, userId));
    for (const { id } of ownStudents) {
      const docs = await tx.delete(documents).where(eq(documents.studentId, id)).returning({ filePath: documents.filePath });
      files.push(...docs.map((d) => d.filePath));
      await tx.delete(studentProfiles).where(eq(studentProfiles.studentId, id));
      await tx.delete(activities).where(eq(activities.studentId, id)); // feedback cascades
      await tx.delete(tasks).where(eq(tasks.studentId, id));
      await tx.delete(studentUniversities).where(eq(studentUniversities.studentId, id));
      await tx.delete(notifications).where(eq(notifications.studentId, id));
    }

    await tx.update(counselors).set({ contactEmail: null, specialization: null, bio: null }).where(eq(counselors.userId, userId));
    await tx.delete(plannerEvents).where(eq(plannerEvents.userId, userId));
    await tx.delete(notifications).where(eq(notifications.userId, userId));
    await tx.delete(messages).where(or(eq(messages.senderId, userId), eq(messages.receiverId, userId)));
    await tx.delete(googleCalendarConnections).where(eq(googleCalendarConnections.userId, userId));
    await tx.execute(sql`DELETE FROM sessions WHERE sess->'user'->>'id' = ${userId}`);

    await tx
      .update(users)
      .set({
        email: null,
        emailHash: null,
        firstName: null,
        lastName: null,
        phoneNumber: null,
        profileImageUrl: null,
        password: null,
        resetToken: null,
        resetTokenExpiry: null,
        pushSubscription: null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId));
  });
  files.forEach(removeUploadedFile);
}

// Clears every account that has been archived for longer than the retention period.
export async function purgeExpiredArchives(now = new Date()): Promise<number> {
  const candidates = await db
    .select({ id: users.id, deletedAt: users.deletedAt })
    .from(users)
    .where(
      and(
        eq(users.isDeleted, true),
        isNotNull(users.deletedAt),
        // Skip accounts that were already cleared
        or(isNotNull(users.email), isNotNull(users.firstName), isNotNull(users.lastName), isNotNull(users.password), isNotNull(users.phoneNumber)),
      ),
    );

  let purged = 0;
  for (const user of candidates) {
    if (purgeDate(user.deletedAt!) > now) continue;
    try {
      await purgeUser(user.id);
      purged++;
    } catch (error) {
      console.error(`[archive] Could not clear archived account ${user.id}:`, error);
    }
  }
  return purged;
}

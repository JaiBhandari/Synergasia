// Shared access-control and data-protection helpers.
import { storage } from "./storage";

// Account secrets that must never appear in an API response. Many queries return whole
// user rows, so they are stripped centrally when the response is serialized.
const NEVER_SENT = new Set(["password", "emailHash", "resetTokenExpiry", "pushSubscription", "smtpPassword"]);

export function jsonReplacer(this: any, key: string, value: unknown) {
  if (NEVER_SENT.has(key)) return undefined;
  // The password reset flow returns { message, resetToken }; a user row (which has an id) must not
  if (key === "resetToken" && this && typeof this === "object" && "id" in this) return undefined;
  return value;
}

export const MIN_PASSWORD_LENGTH = 6;

export function isValidPassword(password: unknown): password is string {
  return typeof password === "string" && password.length >= MIN_PASSWORD_LENGTH;
}

// The user `actor` is allowed to edit: themselves, or, for an admin, one of their own
// counselors or students. Returns undefined otherwise.
export async function findManagedUser(actor: { id: string; role: string }, targetId: string) {
  const target = await storage.getUser(targetId);
  if (!target) return undefined;
  if (target.id === actor.id) return target;
  if (actor.role !== "admin" || (target.role !== "counselor" && target.role !== "student")) return undefined;

  const record: any =
    target.role === "counselor"
      ? await storage.getCounselorByUserId(target.id)
      : await storage.getStudentByUserId(target.id);
  const ownerId = record?.adminId ?? target.adminId;
  return ownerId === actor.id ? target : undefined;
}

// The tenant (admin) a signed-in admin, counselor or student belongs to.
export async function tenantOf(actor: { id: string; role: string }): Promise<string | null> {
  if (actor.role === "admin") return actor.id;
  if (actor.role === "counselor") return (await storage.getCounselorByUserId(actor.id))?.adminId ?? null;
  if (actor.role === "student") {
    const student: any = await storage.getStudentByUserId(actor.id);
    return student?.adminId ?? null;
  }
  return null;
}

// Counselors only get the documents a student has shared, plus their own uploads.
export function counselorCanAccessDocument(
  document: { isPublic: boolean | null; uploadedBy: string; counselorId: number | null },
  counselorId: number,
) {
  return !!document.isPublic || (document.uploadedBy === "counselor" && Number(document.counselorId) === Number(counselorId));
}

// Test and setup logins whose passwords are published in this repository.
const PUBLIC_LOGINS: Record<string, string> = {
  "developer@synergasia.com": "dev123",
  "admin@synergasia.com": "hello",
  "test.admin@synergasia.com": "Test@1234",
  "test.counselor@synergasia.com": "Test@1234",
  "test.student@synergasia.com": "Test@1234",
  "test.student2@synergasia.com": "Test@1234",
};

// Published passwords are refused on a production server.
export function isBlockedPublicLogin(email: string, password: string) {
  const production = process.env.NODE_ENV === "production" || !!process.env.PROD_DATABASE_URL;
  return production && PUBLIC_LOGINS[email.toLowerCase().trim()] === password;
}

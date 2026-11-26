import { beforeAll, describe, expect, it } from "vitest";
import { getLoggedInAgent, randomEmail, request } from "./helpers";
import { createTenant, loginStatus, PASSWORD } from "./tenant";

type Tenant = Awaited<ReturnType<typeof createTenant>>;
let a: Tenant;
let b: Tenant;
let aStudent: Awaited<ReturnType<typeof getLoggedInAgent>>;
let aCounselor: Awaited<ReturnType<typeof getLoggedInAgent>>;
let universityId: number;
let privateDocumentId: number;

beforeAll(async () => {
  a = await createTenant();
  b = await createTenant();
  aStudent = await getLoggedInAgent(a.studentEmail, PASSWORD);
  aCounselor = await getLoggedInAgent(a.counselorEmail, PASSWORD);
  universityId = (await a.admin.post("/api/universities").send({ name: "Tenant A University" })).body.id;
  privateDocumentId = (await aStudent
    .post("/api/documents/upload")
    .field("documentType", "other")
    .field("isPublic", "false")
    .attach("file", Buffer.from("%PDF-1.4 private"), { filename: "private.pdf", contentType: "application/pdf" })).body.id;
  expect(privateDocumentId).toBeTruthy();
});

describe("Account takeover and privilege escalation", () => {
  it("stops an admin changing another tenant's password or details", async () => {
    const password = await b.admin.put(`/api/users/${a.studentUserId}/password`).send({ password: "Stolen@1234" });
    const details = await b.admin.patch(`/api/users/${a.studentUserId}`).send({ email: randomEmail() });
    const names = await b.admin.put(`/api/users/${a.adminId}`).send({ firstName: "Changed" });
    expect([password.status, details.status, names.status]).toEqual([403, 403, 403]);
    expect(await loginStatus(a.studentEmail)).toBe(200);
  });

  it("stops an admin changing the developer's password", async () => {
    const res = await a.admin.put("/api/users/dev_001/password").send({ password: "Stolen@1234" });
    expect(res.status).toBe(403);
  });

  it("stops an admin creating a developer or promoting a user", async () => {
    const created = await a.admin
      .post("/api/users")
      .send({ email: randomEmail(), firstName: "X", lastName: "Y", role: "developer", password: PASSWORD });
    expect(created.status).toBe(400);
    await a.admin.patch(`/api/users/${a.studentUserId}`).send({ firstName: "Still", role: "developer" });
    expect((await aStudent.get("/api/auth/user")).body.role).toBe("student");
  });

  it("does not accept a 6-digit code as a password reset token", async () => {
    const res = await request.post("/api/auth/reset-password").send({ token: "123456", password: "Another@1234" });
    expect(res.status).toBe(400);
  });
});

describe("Data exposure", () => {
  it("never returns password hashes", async () => {
    for (const res of [
      await a.admin.get("/api/students"),
      await a.admin.get("/api/counselors"),
      await aStudent.get("/api/auth/user"),
      await aStudent.get(`/api/documents/${a.student.id}`),
    ]) {
      expect(res.status).toBe(200);
      expect(res.text).not.toMatch(/"(password|emailHash|resetToken)"/);
    }
  });

  it("keeps a student's private document from their counselor", async () => {
    expect((await aCounselor.get(`/api/documents/download/${privateDocumentId}`)).status).toBe(403);
    expect((await aCounselor.delete(`/api/documents/${privateDocumentId}`)).status).toBe(403);
    expect((await aStudent.get(`/api/documents/download/${privateDocumentId}`)).status).toBe(200);
  });

  it("keeps student records and tasks from the developer role", async () => {
    expect((await a.developer.get(`/api/documents/${a.student.id}`)).status).toBe(403);
    expect((await a.developer.get(`/api/documents/download/${privateDocumentId}`)).status).toBe(403);
    expect((await a.developer.get("/api/tasks")).status).toBe(403);
    expect((await a.developer.get("/api/universities")).status).toBe(403);
  });

  it("stops one tenant touching another's records", async () => {
    expect((await b.admin.put(`/api/universities/${universityId}`).send({ name: "Hijacked" })).status).toBe(404);
    expect((await b.admin.delete(`/api/universities/${universityId}`)).status).toBe(404);
    expect((await b.admin.get(`/api/documents/download/${privateDocumentId}`)).status).toBe(403);
    const field = await b.admin.post("/api/messages").send({ receiverId: a.studentUserId, subject: "Hi", content: "Hi" });
    expect(field.status).toBe(403);
    const bStudent = await getLoggedInAgent(b.studentEmail, PASSWORD);
    expect((await bStudent.post(`/api/students/0/universities`).send({ universityId })).status).toBe(404);
  });

  it("does not serve uploads or server files without permission", async () => {
    const root = process.cwd().replace(/\\/g, "/").replace(/^\/?/, "/");
    for (const file of [".env", "server/routes.ts", "package.json"]) {
      const res = await request.get(`/@fs${root}/${file}`);
      expect(res.status).toBe(403);
      expect(res.text).not.toMatch(/SESSION_SECRET|registerRoutes|"dependencies"/);
    }
  });
});

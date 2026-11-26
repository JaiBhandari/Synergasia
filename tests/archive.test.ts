import { beforeAll, describe, expect, it } from "vitest";
import { getLoggedInAgent } from "./helpers";
import { createTenant, loginStatus, PASSWORD } from "./tenant";

let t: Awaited<ReturnType<typeof createTenant>>;

beforeAll(async () => {
  t = await createTenant();
});

describe("Archiving and restoring a student", () => {
  let taskId: number;
  let activityId: number;
  let documentId: number;
  let session: Awaited<ReturnType<typeof getLoggedInAgent>>;

  beforeAll(async () => {
    session = await getLoggedInAgent(t.studentEmail, PASSWORD);
    taskId = (await t.admin.post("/api/tasks").send({ studentId: t.student.id, title: "Essay draft" })).body.id;
    activityId = (await session.post("/api/activities").send({ type: "projects", title: "Robotics" })).body.id;
    documentId = (await session
      .post("/api/documents/upload")
      .field("documentType", "other")
      .field("isPublic", "true")
      .attach("file", Buffer.from("%PDF-1.4 hello"), { filename: "note.pdf", contentType: "application/pdf" })).body.id;
    expect(taskId && activityId && documentId).toBeTruthy();
  });

  it("blocks login and ends the open session", async () => {
    expect((await t.admin.delete(`/api/students/${t.student.adminStudentId}`)).status).toBe(200);
    expect(await loginStatus(t.studentEmail)).toBe(401);
    expect((await session.get("/api/auth/user")).status).toBe(401);
  });

  it("lists the student with their email and hides their tasks", async () => {
    const archived = (await t.admin.get("/api/students/archived")).body;
    expect(archived.map((s: any) => s.user.email)).toContain(t.studentEmail);
    const tasks = (await t.admin.get("/api/tasks")).body;
    expect(tasks.map((task: any) => task.id)).not.toContain(taskId);
  });

  it("refuses to restore with the wrong email", async () => {
    const res = await t.admin
      .put(`/api/students/admin/${t.student.adminStudentId}/restore`)
      .send({ email: "someone.else@example.com" });
    expect(res.status).toBe(400);
  });

  it("restores the login and all the data", async () => {
    const res = await t.admin
      .put(`/api/students/admin/${t.student.adminStudentId}/restore`)
      .send({ email: t.studentEmail });
    expect(res.status).toBe(200);
    const agent = await getLoggedInAgent(t.studentEmail, PASSWORD);
    expect((await agent.get("/api/tasks")).body.map((x: any) => x.id)).toContain(taskId);
    expect((await agent.get(`/api/students/${t.student.id}/activities`)).body.map((x: any) => x.id)).toContain(activityId);
    expect((await agent.get(`/api/documents/download/${documentId}`)).status).toBe(200);
  });

  it("reports a conflict if the email was reused in the meantime", async () => {
    await t.admin.delete(`/api/students/${t.student.adminStudentId}`);
    const reused = await t.admin
      .post("/api/users")
      .send({ email: t.studentEmail, firstName: "New", lastName: "Person", role: "student", password: PASSWORD });
    expect(reused.status).toBe(200);
    const res = await t.admin
      .put(`/api/students/admin/${t.student.adminStudentId}/restore`)
      .send({ email: t.studentEmail });
    expect(res.status).toBe(409);
  });
});

describe("Archiving and restoring an admin", () => {
  let tenant: Awaited<ReturnType<typeof createTenant>>;

  beforeAll(async () => {
    tenant = await createTenant();
  });

  it("restores a counselor", async () => {
    await tenant.admin.delete(`/api/students/${tenant.student.adminStudentId}`);
    // A counselor can only be archived once they have no active students
    expect((await tenant.admin.delete(`/api/counselors/${tenant.counselor.adminCounselorId}`)).status).toBe(200);
    expect(await loginStatus(tenant.counselorEmail)).toBe(401);
    const res = await tenant.admin
      .put(`/api/counselors/admin/${tenant.counselor.adminCounselorId}/restore`)
      .send({ email: tenant.counselorEmail });
    expect(res.status).toBe(200);
    expect(await loginStatus(tenant.counselorEmail)).toBe(200);
  });

  it("archives the admin's whole tenant", async () => {
    expect((await tenant.developer.delete(`/api/developer/admins/${tenant.adminId}`)).status).toBe(200);
    expect(await loginStatus(tenant.adminEmail)).toBe(401);
    expect(await loginStatus(tenant.counselorEmail)).toBe(401);
    expect((await tenant.admin.get("/api/students")).status).toBe(401);
    const archived = (await tenant.developer.get("/api/developer/deleted-admins")).body;
    expect(archived.map((a: any) => a.email)).toContain(tenant.adminEmail);
  });

  it("restores the admin and those archived with them, but no one archived earlier", async () => {
    const res = await tenant.developer
      .put(`/api/users/${tenant.adminId}/restore`)
      .send({ email: tenant.adminEmail });
    expect(res.status).toBe(200);
    expect(res.body.restored).toBe(1);
    expect(await loginStatus(tenant.adminEmail)).toBe(200);
    expect(await loginStatus(tenant.counselorEmail)).toBe(200);
    expect(await loginStatus(tenant.studentEmail)).toBe(401);
  });
});

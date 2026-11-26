// Builds a throwaway tenant (admin, counselor, student) for the archive and security tests.
import supertest from "supertest";
import { DEVELOPER, getLoggedInAgent, randomEmail } from "./helpers";

export const PASSWORD = "Tenant@1234";

export async function createTenant() {
  const developer = await getLoggedInAgent(DEVELOPER.email, DEVELOPER.password);

  const adminEmail = randomEmail();
  const adminRes = await developer
    .post("/api/developer/admins")
    .send({ email: adminEmail, firstName: "Tenant", lastName: "Admin", password: PASSWORD });
  const adminId: string = adminRes.body.id;
  const admin = await getLoggedInAgent(adminEmail, PASSWORD);

  const counselorEmail = randomEmail();
  const counselorUser = await admin
    .post("/api/users")
    .send({ email: counselorEmail, firstName: "Tenant", lastName: "Counselor", role: "counselor", password: PASSWORD });
  const counselor = (await admin.get("/api/counselors")).body[0];

  const studentEmail = randomEmail();
  const studentUser = await admin.post("/api/users").send({
    email: studentEmail, firstName: "Tenant", lastName: "Student", role: "student", password: PASSWORD, counselorId: counselor.id,
  });
  const student = (await admin.get("/api/students")).body[0];

  return {
    developer,
    admin,
    adminId,
    adminEmail,
    counselor,
    counselorEmail,
    counselorUserId: counselorUser.body.id as string,
    student,
    studentEmail,
    studentUserId: studentUser.body.id as string,
  };
}

export async function loginStatus(email: string, password = PASSWORD) {
  const res = await supertest("http://localhost:5000").post("/api/auth/login").send({ email, password });
  return res.status;
}

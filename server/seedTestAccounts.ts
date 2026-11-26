// Test accounts (developer, admin, counselor, students) with realistic sample data.
// Created automatically on server start in non-production environments (see server/index.ts),
// and also runnable on its own via `npm run db:seed`. Safe to re-run: the developer login and
// the admin's sample data are each skipped if they already exist. Goes through the storage layer
// so encrypted fields are encrypted exactly as the app does it.
// The logins are documented in README.md.
import crypto from "crypto";
import bcrypt from "bcrypt";
import type { DatabaseStorage } from "./storage";
import { DatabaseStorage as Storage } from "./storage";
import { isLocalDatabase } from "./isLocalDatabase";
import { hasArchivedEmail } from "./archive";

export const TEST_PASSWORD = "Test@1234";
// Same login that setup-developer.ts creates and tests/helpers.ts expects.
export const DEVELOPER_LOGIN = { email: "developer@synergasia.com", password: "dev123" };

const PASSWORD = TEST_PASSWORD;

const ADMIN = { email: "test.admin@synergasia.com", firstName: "Alex", lastName: "Morgan" };
const COUNSELOR = { email: "test.counselor@synergasia.com", firstName: "Priya", lastName: "Shah" };
const STUDENTS = [
  { email: "test.student@synergasia.com", firstName: "Maya", lastName: "Chen" },
  { email: "test.student2@synergasia.com", firstName: "Omar", lastName: "Haddad" },
];

async function createUser(
  storage: DatabaseStorage,
  data: { email: string; firstName: string; lastName: string },
  role: "admin" | "counselor" | "student",
  adminId: string | null,
) {
  return storage.upsertUser({
    id: crypto.randomUUID(),
    ...data,
    role,
    password: await bcrypt.hash(PASSWORD, 10),
    adminId,
  });
}

// The developer can manage every admin, so it is only ever created on a local database.
async function seedDeveloper(storage: DatabaseStorage) {
  if (!isLocalDatabase() || (await storage.getUserByEmail(DEVELOPER_LOGIN.email))) {
    return false;
  }
  await storage.upsertUser({
    id: "dev_001",
    email: DEVELOPER_LOGIN.email,
    firstName: "Developer",
    lastName: "Admin",
    role: "developer",
    password: await bcrypt.hash(DEVELOPER_LOGIN.password, 10),
  });
  console.log(`[seed] Created developer account: ${DEVELOPER_LOGIN.email} (password: ${DEVELOPER_LOGIN.password})`);
  return true;
}

// Returns true if anything was created.
export async function seedTestAccounts(storage: DatabaseStorage = new Storage()) {
  const createdDeveloper = await seedDeveloper(storage);
  if ((await storage.getUserByEmail(ADMIN.email)) || (await hasArchivedEmail(ADMIN.email))) {
    return createdDeveloper;
  }

  // Accounts, mirroring POST /api/users
  const admin = await createUser(storage, ADMIN, "admin", null);
  const counselorUser = await createUser(storage, COUNSELOR, "counselor", admin.id);
  const counselor = await storage.createCounselor({
    userId: counselorUser.id,
    contactEmail: COUNSELOR.email,
    adminId: admin.id,
    specialization: "US & UK admissions",
    bio: "Former admissions reader with eight years of counseling experience.",
  });

  const studentRecords = [];
  for (const s of STUDENTS) {
    const user = await createUser(storage, s, "student", admin.id);
    studentRecords.push(await storage.createStudent({ userId: user.id, counselorId: counselor.id, adminId: admin.id }));
  }
  const [maya, omar] = studentRecords;

  // Profile field categories and fields, as an admin would configure them
  const categoryDefs = [
    { name: "Main Profile", value: "main_profile", isDefault: true },
    { name: "Academics", value: "academics", isDefault: true },
    { name: "Extracurricular", value: "extracurricular", isDefault: true },
    { name: "Supercurricular", value: "supercurricular", isDefault: true },
    { name: "Application Goals", value: "application_goals", isDefault: false },
  ];
  const categories: Record<string, number> = {};
  for (const c of categoryDefs) {
    const created = await storage.createProfileFieldCategory({ ...c, adminId: admin.id } as any);
    categories[c.value] = created.id;
  }

  const fieldDefs = [
    { cat: "main_profile", fieldName: "date_of_birth", fieldLabel: "Date of Birth", fieldType: "date" },
    { cat: "main_profile", fieldName: "nationality", fieldLabel: "Nationality", fieldType: "text" },
    { cat: "main_profile", fieldName: "school", fieldLabel: "Current School", fieldType: "text" },
    { cat: "main_profile", fieldName: "grade_level", fieldLabel: "Grade Level", fieldType: "select", options: ["Grade 10", "Grade 11", "Grade 12"] },
    { cat: "academics", fieldName: "curriculum", fieldLabel: "Curriculum", fieldType: "select", options: ["IB", "A-Levels", "AP", "CBSE"] },
    { cat: "academics", fieldName: "predicted_grades", fieldLabel: "Predicted Grades", fieldType: "text" },
    { cat: "academics", fieldName: "sat_score", fieldLabel: "SAT Score", fieldType: "number" },
    { cat: "academics", fieldName: "ielts_score", fieldLabel: "IELTS Score", fieldType: "number" },
    { cat: "extracurricular", fieldName: "sports", fieldLabel: "Sports", fieldType: "text" },
    { cat: "extracurricular", fieldName: "leadership_roles", fieldLabel: "Leadership Roles", fieldType: "textarea" },
    { cat: "supercurricular", fieldName: "reading_list", fieldLabel: "Academic Reading", fieldType: "textarea" },
    { cat: "supercurricular", fieldName: "online_courses_taken", fieldLabel: "MOOCs Completed", fieldType: "text" },
    { cat: "application_goals", fieldName: "intended_major", fieldLabel: "Intended Major", fieldType: "text" },
    { cat: "application_goals", fieldName: "target_countries", fieldLabel: "Target Countries", fieldType: "text" },
    { cat: "application_goals", fieldName: "budget", fieldLabel: "Annual Budget (USD)", fieldType: "text" },
  ];
  const fields: Record<string, number> = {};
  for (const f of fieldDefs) {
    const created = await storage.createProfileField({
      adminId: admin.id,
      categoryId: categories[f.cat],
      fieldName: f.fieldName,
      fieldLabel: f.fieldLabel,
      fieldType: f.fieldType,
      options: (f as any).options ?? null,
      isRequired: false,
      isEditable: true,
    });
    fields[f.fieldName] = created.id;
  }

  const fill = (studentId: number, values: Record<string, string>) =>
    storage.batchUpsertStudentProfile(
      studentId,
      Object.entries(values).map(([name, value]) => ({ fieldId: fields[name], value })),
    );

  await fill(maya.id, {
    date_of_birth: "2008-04-17",
    nationality: "Singaporean",
    school: "United World College of South East Asia",
    grade_level: "Grade 12",
    curriculum: "IB",
    predicted_grades: "42/45 (HL Maths AA 7, HL Physics 7, HL Economics 6)",
    sat_score: "1540",
    ielts_score: "8.5",
    sports: "Varsity badminton",
    leadership_roles: "Head of the Robotics Society; Student Council treasurer (2024-25).",
    reading_list: "The Code Book (Simon Singh); Gödel, Escher, Bach (Douglas Hofstadter).",
    online_courses_taken: "MIT 6.0001 Intro to CS (edX); Stanford Machine Learning (Coursera)",
    intended_major: "Computer Science",
    target_countries: "USA, UK, Canada",
    budget: "60,000",
  });
  await fill(omar.id, {
    nationality: "Jordanian",
    school: "Amman Baccalaureate School",
    grade_level: "Grade 11",
    curriculum: "IB",
    predicted_grades: "39/45",
    intended_major: "Economics",
    target_countries: "UK, Netherlands",
  });
  await storage.updateStudent(maya.id, { profileStatus: "in_progress" });

  // Universities in the admin's list, and Maya's shortlist
  const uniDefs = [
    { name: "Massachusetts Institute of Technology", location: "Cambridge, MA, USA", website: "https://www.mit.edu", overallRanking: 1, admissionRate: "4.5%", tuitionFee: "$60,156", campusSetting: "Urban", category: "reach" },
    { name: "Stanford University", location: "Stanford, CA, USA", website: "https://www.stanford.edu", overallRanking: 3, admissionRate: "3.9%", tuitionFee: "$62,484", campusSetting: "Suburban", category: "reach" },
    { name: "University of Toronto", location: "Toronto, ON, Canada", website: "https://www.utoronto.ca", overallRanking: 21, admissionRate: "43%", tuitionFee: "CAD 61,720", campusSetting: "Urban", category: "target" },
    { name: "University of Edinburgh", location: "Edinburgh, UK", website: "https://www.ed.ac.uk", overallRanking: 27, admissionRate: "33%", tuitionFee: "£29,800", campusSetting: "Urban", category: "target" },
    { name: "University of Waterloo", location: "Waterloo, ON, Canada", website: "https://uwaterloo.ca", overallRanking: 115, admissionRate: "53%", tuitionFee: "CAD 66,000", campusSetting: "Suburban", category: "safety" },
  ] as const;
  for (const { category, ...u } of uniDefs) {
    const uni = await storage.createUniversity({ ...u, adminId: admin.id });
    await storage.addStudentUniversity(maya.id, uni.id, category);
  }

  // Activities, with counselor feedback on a couple of them
  const activityDefs = [
    {
      type: "competitions", title: "International Olympiad in Informatics - National Selection", organization: "Singapore Informatics Olympiad",
      position: "Finalist", hours: 6, weeks: 20, startDate: new Date("2025-01-10"), endDate: new Date("2025-05-30"), status: "completed",
      description: "Competitive programming contest; placed in the top 8 nationally.", achievements: "Silver medal; selected for national training squad.",
      skills: "Algorithms, C++", feedback: "Excellent result. Lead with this in the Common App activities list.",
    },
    {
      type: "research", title: "Low-cost air quality sensor network", organization: "NUS High School Research Programme",
      position: "Student Researcher", hours: 5, weeks: 16, startDate: new Date("2025-06-01"), endDate: null, status: "in_progress",
      description: "Building a mesh of ESP32 sensors to map PM2.5 across campus.", responsibilities: "Hardware design, data pipeline, analysis.",
      learning: "Sensor calibration and time-series analysis.", skills: "Python, embedded systems",
      feedback: "Aim to have a write-up ready before the Early Action deadline.",
    },
    {
      type: "internships", title: "Software Engineering Intern", organization: "Grab", position: "Intern", hours: 40, weeks: 6,
      startDate: new Date("2025-07-01"), endDate: new Date("2025-08-15"), status: "completed",
      description: "Worked on internal tooling for the payments team.", achievements: "Shipped a dashboard used by 30+ engineers.", skills: "TypeScript, React",
    },
    {
      type: "online_courses", title: "CS50: Introduction to Computer Science", organization: "Harvard / edX", hours: 8, weeks: 12,
      startDate: new Date("2026-01-05"), status: "planned", description: "Planned for the winter break.",
    },
  ] as const;
  for (const { feedback, ...a } of activityDefs as any) {
    const activity = await storage.createActivity({ ...a, studentId: maya.id });
    if (feedback) await storage.createActivityFeedback(activity.id, counselor.id, feedback);
  }
  await storage.createActivity({ studentId: omar.id, type: "projects", title: "School economics newsletter", position: "Editor", status: "in_progress" } as any);

  // Tasks
  const inDays = (n: number) => new Date(Date.now() + n * 86_400_000);
  await storage.createTask({ adminId: admin.id, studentId: maya.id, counselorId: counselor.id, title: "Draft Common App personal statement", description: "First draft, 650 words max.", status: "in_progress", dueDate: inDays(10) } as any);
  await storage.createTask({ adminId: admin.id, studentId: maya.id, counselorId: counselor.id, title: "Request teacher recommendations", status: "pending", dueDate: inDays(21) } as any);
  await storage.createTask({ adminId: admin.id, studentId: maya.id, counselorId: counselor.id, title: "Submit SAT score report", status: "complete", completedAt: new Date() } as any);

  console.log(`[seed] Created test accounts (password: ${PASSWORD}): ${[ADMIN, COUNSELOR, ...STUDENTS].map((u) => u.email).join(", ")}`);
  return true;
}

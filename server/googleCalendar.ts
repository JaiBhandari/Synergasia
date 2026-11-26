import crypto from "crypto";
import { OAuth2Client } from "google-auth-library";
import { eq, and, gte } from "drizzle-orm";
import { db } from "./db";
import { googleCalendarConnections, plannerEvents, type PlannerEvent, type GoogleCalendarConnection } from "@shared/schema";
import { encryptField, decryptField } from "./encryption";

// Google Calendar integration.
//
// Each user connects their own Google account. Synergasia then:
//  - pushes every planner event the user owns (personal events, events a counselor/admin
//    adds to their planner, and task due dates) into a dedicated "Synergasia" calendar, and
//  - reads the user's other Google calendars so they can be shown read-only in the planner.
// Edits made in Google to Synergasia events are not pulled back.

const API = "https://www.googleapis.com/calendar/v3";
const CALENDAR_NAME = "Synergasia";

const SCOPES = [
  "openid",
  "email",
  // Create and fully manage calendars this app creates (the "Synergasia" calendar)
  "https://www.googleapis.com/auth/calendar.app.created",
  // Read the user's other calendars for the read-only overlay
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  "https://www.googleapis.com/auth/calendar.events.readonly",
];

export function isGoogleCalendarConfigured(): boolean {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

function newOAuthClient(redirectUri?: string) {
  return new OAuth2Client({
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    redirectUri,
  });
}

export function getRedirectUri(req: any): string {
  return process.env.GOOGLE_REDIRECT_URI || `${req.protocol}://${req.get("host")}/api/google-calendar/callback`;
}

export function createOAuthState(): string {
  return crypto.randomBytes(24).toString("hex");
}

export function getAuthUrl(redirectUri: string, state: string): string {
  return newOAuthClient(redirectUri).generateAuthUrl({
    access_type: "offline",
    // select_account: let the student choose which Google account to sync with, even if the
    // browser is already signed in to one. consent: always return a refresh token on reconnect.
    prompt: "select_account consent",
    include_granted_scopes: true,
    scope: SCOPES,
    state,
  });
}

// Authorised clients are cached per user so access tokens are reused until they expire.
const clientCache = new Map<string, OAuth2Client>();

async function getConnection(userId: string): Promise<GoogleCalendarConnection | undefined> {
  const [conn] = await db
    .select()
    .from(googleCalendarConnections)
    .where(eq(googleCalendarConnections.userId, userId))
    .limit(1);
  return conn;
}

function clientFor(conn: GoogleCalendarConnection): OAuth2Client {
  let client = clientCache.get(conn.userId);
  if (!client) {
    client = newOAuthClient();
    client.setCredentials({ refresh_token: decryptField(conn.refreshToken) });
    clientCache.set(conn.userId, client);
  }
  return client;
}

function statusOf(error: any): number | undefined {
  return error?.response?.status ?? error?.status;
}

async function call<T = any>(client: OAuth2Client, method: string, path: string, data?: any, params?: any): Promise<T> {
  const res = await client.request<T>({ url: `${API}${path}`, method: method as any, data, params });
  return res.data;
}

async function recordSyncResult(userId: string, error: any | null) {
  // invalid_grant means the user revoked access in Google; they need to reconnect.
  const message = error
    ? (error?.response?.data?.error === "invalid_grant" || error?.message?.includes("invalid_grant")
        ? "Google access was revoked. Please reconnect Google Calendar."
        : String(error?.message || error).slice(0, 500))
    : null;
  await db
    .update(googleCalendarConnections)
    .set(error ? { lastSyncError: message } : { lastSyncError: null, lastSyncedAt: new Date() })
    .where(eq(googleCalendarConnections.userId, userId));
}

async function createSynergasiaCalendar(client: OAuth2Client, userId: string, timeZone?: string | null): Promise<string> {
  const calendar = await call<{ id: string }>(client, "POST", "/calendars", {
    summary: CALENDAR_NAME,
    description: "Events from your Synergasia planner. Managed by Synergasia - changes made here are not synced back.",
    ...(timeZone ? { timeZone } : {}),
  });
  await db
    .update(googleCalendarConnections)
    .set({ calendarId: calendar.id })
    .where(eq(googleCalendarConnections.userId, userId));
  return calendar.id;
}

export async function completeConnection(code: string, redirectUri: string, userId: string, timeZone?: string) {
  const oauth = newOAuthClient(redirectUri);
  const { tokens } = await oauth.getToken(code);
  if (!tokens.refresh_token) {
    throw new Error("Google did not return a refresh token");
  }

  let googleEmail: string | null = null;
  if (tokens.id_token) {
    const ticket = await oauth.verifyIdToken({ idToken: tokens.id_token, audience: process.env.GOOGLE_CLIENT_ID });
    googleEmail = ticket.getPayload()?.email ?? null;
  }

  const existing = await getConnection(userId);
  const values = {
    googleEmail,
    refreshToken: encryptField(tokens.refresh_token),
    timeZone: timeZone || existing?.timeZone || null,
    lastSyncError: null,
  };
  if (existing) {
    await db.update(googleCalendarConnections).set(values).where(eq(googleCalendarConnections.userId, userId));
  } else {
    await db.insert(googleCalendarConnections).values({ userId, ...values });
  }
  clientCache.delete(userId);

  const conn = (await getConnection(userId))!;
  const client = clientFor(conn);

  // Reuse the Synergasia calendar from a previous connection if it still exists
  let calendarId = conn.calendarId;
  if (calendarId) {
    try {
      await call(client, "GET", `/calendars/${encodeURIComponent(calendarId)}`);
    } catch {
      calendarId = null;
    }
  }
  if (!calendarId) {
    await createSynergasiaCalendar(client, userId, values.timeZone);
  }

  // Backfill recent and upcoming events in the background
  backfillUserEvents(userId).catch((error) => console.error("Google Calendar backfill failed:", error?.message));
}

export async function disconnect(userId: string) {
  const conn = await getConnection(userId);
  if (!conn) return;
  const client = clientFor(conn);
  // Remove the Synergasia calendar so nothing is left behind in the user's account
  if (conn.calendarId) {
    try {
      await call(client, "DELETE", `/calendars/${encodeURIComponent(conn.calendarId)}`);
    } catch (error) {
      console.warn("Could not delete Synergasia Google calendar:", statusOf(error));
    }
  }
  try {
    await client.revokeToken(decryptField(conn.refreshToken));
  } catch (error) {
    console.warn("Could not revoke Google token:", statusOf(error));
  }
  clientCache.delete(userId);
  await db.delete(googleCalendarConnections).where(eq(googleCalendarConnections.userId, userId));
}

export async function getStatus(userId: string) {
  const conn = await getConnection(userId);
  return {
    configured: isGoogleCalendarConfigured(),
    connected: !!conn,
    googleEmail: conn?.googleEmail ?? null,
    lastSyncedAt: conn?.lastSyncedAt ?? null,
    lastSyncError: conn?.lastSyncError ?? null,
  };
}

// --- Pushing planner events -------------------------------------------------

// Google accepts client-chosen event ids (base32hex: a-v, 0-9), so the id is derived from the
// planner event id. That makes upserts idempotent and needs no extra column.
function googleEventId(eventId: number) {
  return `sgplanner${eventId}`;
}

function minutesOf(interval: string | null, value: number | null): number | null {
  if (!interval || !value) return null;
  if (interval === "minutes") return value;
  if (interval === "hours") return value * 60;
  if (interval === "days") return value * 60 * 24;
  return null;
}

function toGoogleEvent(event: PlannerEvent) {
  const start = new Date(event.startDate);
  const end = event.endDate && new Date(event.endDate) > start ? new Date(event.endDate) : new Date(start.getTime() + 30 * 60 * 1000);

  // Synergasia reminders fire at endDate - i * interval; Google reminders are relative to the
  // start, so convert and keep the ones that land before the start (Google's limit: 5, <= 4 weeks).
  const intervalMinutes = minutesOf(event.reminderInterval, event.reminderIntervalValue);
  const overrides: { method: string; minutes: number }[] = [];
  if (event.endDate && event.reminderCount && intervalMinutes) {
    const spanMinutes = Math.round((new Date(event.endDate).getTime() - start.getTime()) / 60000);
    for (let i = 1; i <= event.reminderCount && overrides.length < 5; i++) {
      const minutes = i * intervalMinutes - spanMinutes;
      if (minutes >= 0 && minutes <= 40320) overrides.push({ method: "popup", minutes });
    }
  }

  return {
    id: googleEventId(event.id),
    status: "confirmed",
    summary: event.title,
    description: event.description || undefined,
    start: { dateTime: start.toISOString() },
    end: { dateTime: end.toISOString() },
    reminders: overrides.length ? { useDefault: false, overrides } : { useDefault: true },
    source: { title: "Synergasia", url: process.env.APP_BASE_URL || undefined },
  };
}

async function upsertEvent(conn: GoogleCalendarConnection, event: PlannerEvent) {
  const client = clientFor(conn);
  let calendarId = conn.calendarId || (await createSynergasiaCalendar(client, conn.userId, conn.timeZone));
  const body = toGoogleEvent(event);
  const path = (cal: string) => `/calendars/${encodeURIComponent(cal)}/events`;

  try {
    await call(client, "PUT", `${path(calendarId)}/${body.id}`, body);
    return;
  } catch (error) {
    if (statusOf(error) !== 404) throw error;
  }
  try {
    await call(client, "POST", path(calendarId), body);
  } catch (error) {
    // The user deleted the Synergasia calendar in Google: recreate it and retry once
    if (statusOf(error) !== 404) throw error;
    calendarId = await createSynergasiaCalendar(client, conn.userId, conn.timeZone);
    await call(client, "POST", path(calendarId), body);
  }
}

async function removeEvent(conn: GoogleCalendarConnection, eventId: number) {
  if (!conn.calendarId) return;
  try {
    await call(clientFor(conn), "DELETE", `/calendars/${encodeURIComponent(conn.calendarId)}/events/${googleEventId(eventId)}`);
  } catch (error) {
    const status = statusOf(error);
    if (status !== 404 && status !== 410) throw error;
  }
}

// Operations on the same event run in order, so a quick create-then-update cannot race.
const queues = new Map<number, Promise<void>>();

function enqueue(eventId: number, userId: string, work: (conn: GoogleCalendarConnection) => Promise<void>) {
  if (!isGoogleCalendarConfigured()) return;
  const previous = queues.get(eventId) ?? Promise.resolve();
  const next = previous
    .then(async () => {
      const conn = await getConnection(userId);
      if (!conn) return;
      try {
        await work(conn);
        await recordSyncResult(userId, null);
      } catch (error) {
        console.error(`Google Calendar sync failed for planner event ${eventId}:`, statusOf(error) ?? "", (error as any)?.message);
        await recordSyncResult(userId, error);
      }
    })
    .catch((error) => console.error("Google Calendar sync error:", error?.message))
    .finally(() => {
      if (queues.get(eventId) === next) queues.delete(eventId);
    });
  queues.set(eventId, next);
}

// Fire-and-forget hooks called by the storage layer. They never throw.
export function syncPlannerEvent(event: PlannerEvent) {
  enqueue(event.id, event.userId, (conn) => upsertEvent(conn, event));
}

export function unsyncPlannerEvent(event: Pick<PlannerEvent, "id" | "userId">) {
  enqueue(event.id, event.userId, (conn) => removeEvent(conn, event.id));
}

export async function backfillUserEvents(userId: string) {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const events = await db
    .select()
    .from(plannerEvents)
    .where(and(eq(plannerEvents.userId, userId), gte(plannerEvents.startDate, since)));
  for (const event of events) syncPlannerEvent(event);
  return events.length;
}

// --- Reading the user's other Google calendars ------------------------------

export interface GoogleCalendarEvent {
  id: string;
  title: string;
  start: string;
  end: string | null;
  allDay: boolean;
  calendarName: string;
  color: string | null;
  htmlLink: string | null;
}

export async function listGoogleEvents(userId: string, timeMin: Date, timeMax: Date): Promise<GoogleCalendarEvent[]> {
  const conn = await getConnection(userId);
  if (!conn) return [];
  const client = clientFor(conn);

  const list = await call<{ items?: any[] }>(client, "GET", "/users/me/calendarList", undefined, { minAccessRole: "reader" });
  const calendars = (list.items || []).filter((cal) => cal.id !== conn.calendarId && cal.selected !== false && !cal.hidden);

  const results = await Promise.all(
    calendars.map(async (cal) => {
      try {
        const data = await call<{ items?: any[] }>(client, "GET", `/calendars/${encodeURIComponent(cal.id)}/events`, undefined, {
          timeMin: timeMin.toISOString(),
          timeMax: timeMax.toISOString(),
          singleEvents: true,
          orderBy: "startTime",
          maxResults: 250,
        });
        return (data.items || [])
          .filter((item) => item.status !== "cancelled")
          .map<GoogleCalendarEvent>((item) => ({
            id: `${cal.id}:${item.id}`,
            title: item.summary || "(No title)",
            start: item.start?.dateTime || item.start?.date,
            end: item.end?.dateTime || item.end?.date || null,
            allDay: !item.start?.dateTime,
            calendarName: cal.summaryOverride || cal.summary,
            color: cal.backgroundColor || null,
            htmlLink: item.htmlLink || null,
          }));
      } catch (error) {
        console.warn(`Could not read Google calendar ${cal.id}:`, statusOf(error));
        return [];
      }
    })
  );

  return results.flat().sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
}

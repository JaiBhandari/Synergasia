// Builds the downloadable student profile report as a PDF.
//
// Everything is drawn as vector text with the same fonts and palette the app uses
// (DM Sans, Lora, Playfair Display on warm cream), so the file stays small, crisp
// and searchable. jsPDF and the fonts are loaded lazily, only when a report is made.
import type { jsPDF as JsPDF } from "jspdf";
import dmSansRegularUrl from "@/assets/fonts/DMSans-Regular.ttf?url";
import dmSansSemiBoldUrl from "@/assets/fonts/DMSans-SemiBold.ttf?url";
import loraRegularUrl from "@/assets/fonts/Lora-Regular.ttf?url";
import playfairBoldUrl from "@/assets/fonts/PlayfairDisplay-Bold.ttf?url";

// ---------------------------------------------------------------------------
// Data shape returned by GET /api/students/:id/report-data
// ---------------------------------------------------------------------------

export interface ReportField {
  id: number;
  label: string;
  type: string;
  value: string | null;
  isConfirmed: boolean;
}

export interface ReportProfileSection {
  id: number;
  name: string;
  value: string;
  fields: ReportField[];
}

export interface ReportActivity {
  id: number;
  type: string;
  title: string;
  organization?: string | null;
  position?: string | null;
  hours?: number | null;
  weeks?: number | null;
  startDate?: string | null;
  endDate?: string | null;
  status?: string | null;
  description?: string | null;
  responsibilities?: string | null;
  learning?: string | null;
  achievements?: string | null;
  skills?: string | null;
  awards?: string | null;
  feedback: { feedback: string; createdAt: string; counselorName: string }[];
}

export interface ReportUniversity {
  id: number;
  category: "reach" | "target" | "safety";
  name: string;
  location?: string | null;
  website?: string | null;
  ranking?: number | null;
  admissionRate?: string | null;
  tuitionFee?: string | null;
  setting?: string | null;
}

export interface ReportTask {
  id: number;
  title: string;
  description?: string | null;
  status: "pending" | "in_progress" | "complete" | null;
  dueDate?: string | null;
  completedAt?: string | null;
}

export interface ReportDocument {
  id: number;
  title: string;
  documentType: string;
  fileName: string;
  uploadedBy: string;
  createdAt: string;
}

export interface StudentReportData {
  generatedAt: string;
  student: {
    id: number;
    adminStudentId: number;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    profileStatus: string | null;
    createdAt: string | null;
    lastActivity: string | null;
    counselorName: string | null;
  };
  profileSections: ReportProfileSection[];
  activities: ReportActivity[];
  universities: ReportUniversity[];
  tasks: ReportTask[];
  documents: ReportDocument[];
}

export interface ReportOptions {
  overview: boolean;
  /** Ids of the profile field categories to include */
  profileSectionIds: number[];
  activities: boolean;
  activityFeedback: boolean;
  universities: boolean;
  tasks: boolean;
  documents: boolean;
}

// ---------------------------------------------------------------------------
// Design tokens, converted from the HSL variables in index.css
// ---------------------------------------------------------------------------

type RGB = [number, number, number];

const C = {
  background: [252, 250, 248] as RGB,       // --background 40 33% 98%
  card: [254, 253, 251] as RGB,             // --card
  foreground: [28, 26, 23] as RGB,          // --foreground 30 10% 10%
  muted: [243, 240, 237] as RGB,            // --muted 35 20% 94%
  mutedForeground: [124, 115, 106] as RGB,  // --muted-foreground 30 8% 45%
  border: [229, 225, 220] as RGB,           // --border 35 15% 88%
  terracotta: [215, 105, 66] as RGB,        // --terracotta 16 65% 55%
  terracottaDark: [190, 80, 40] as RGB,     // --terracotta-dark
  cream: [245, 240, 234] as RGB,            // --section-cream
  sage: [217, 232, 223] as RGB,             // --section-sage
  sky: [221, 232, 238] as RGB,              // --section-sky
  peach: [244, 233, 225] as RGB,            // --section-peach
  lavender: [235, 230, 240] as RGB,         // --section-lavender
  success: [40, 138, 81] as RGB,            // --success-600
  warning: [198, 122, 16] as RGB,           // --warning-600
  info: [31, 109, 147] as RGB,
  violet: [104, 78, 145] as RGB,
};

const PILL = {
  success: { bg: C.sage, fg: C.success },
  warning: { bg: [250, 238, 214] as RGB, fg: C.warning },
  info: { bg: C.sky, fg: C.info },
  accent: { bg: C.peach, fg: C.terracottaDark },
  violet: { bg: C.lavender, fg: C.violet },
  neutral: { bg: C.muted, fg: C.mutedForeground },
};
type PillStyle = (typeof PILL)[keyof typeof PILL];

const ACTIVITY_TYPES: Record<string, { label: string; pill: PillStyle }> = {
  competitions: { label: "Competitions", pill: PILL.accent },
  projects: { label: "Projects", pill: PILL.info },
  research: { label: "Research", pill: PILL.violet },
  internships: { label: "Internships", pill: PILL.success },
  online_courses: { label: "Online Courses", pill: PILL.warning },
};

const ACTIVITY_STATUS: Record<string, { label: string; pill: PillStyle }> = {
  planned: { label: "Planned", pill: PILL.neutral },
  in_progress: { label: "In Progress", pill: PILL.warning },
  completed: { label: "Completed", pill: PILL.success },
  on_hold: { label: "On Hold", pill: PILL.accent },
};

const TASK_STATUS: Record<string, { label: string; pill: PillStyle }> = {
  pending: { label: "Pending", pill: PILL.neutral },
  in_progress: { label: "In Progress", pill: PILL.warning },
  complete: { label: "Complete", pill: PILL.success },
};

const PROFILE_STATUS: Record<string, { label: string; pill: PillStyle }> = {
  complete: { label: "Profile Complete", pill: PILL.success },
  in_progress: { label: "Profile In Progress", pill: PILL.warning },
  incomplete: { label: "Profile Incomplete", pill: PILL.accent },
};

const UNI_CATEGORY: Record<string, { label: string; blurb: string; pill: PillStyle }> = {
  reach: { label: "Reach", blurb: "Ambitious choices", pill: PILL.accent },
  target: { label: "Target", blurb: "Strong matches", pill: PILL.info },
  safety: { label: "Safety", blurb: "Likely admits", pill: PILL.success },
};

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function fmtDate(value: string | Date | null | undefined, withDay = true): string {
  if (!value) return "";
  const d = new Date(value);
  if (isNaN(d.getTime())) return String(value);
  return withDay ? `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}` : `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function titleCase(value: string): string {
  return value.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Profile values are stored as strings; some hold JSON arrays/objects or ISO dates. */
export function formatFieldValue(field: Pick<ReportField, "type" | "value">): string {
  const raw = field.value;
  if (raw === null || raw === undefined || String(raw).trim() === "") return "";
  let value: any = raw;
  if (typeof raw === "string" && /^[[{]/.test(raw.trim())) {
    try { value = JSON.parse(raw); } catch { /* plain string */ }
  }
  if (Array.isArray(value)) return value.map((v) => (typeof v === "object" ? v?.label ?? v?.value ?? "" : v)).join(", ");
  if (value && typeof value === "object") return String(value.label ?? value.value ?? value.name ?? JSON.stringify(value));
  const text = String(value);
  if (field.type === "date" && /^\d{4}-\d{2}-\d{2}/.test(text)) return fmtDate(text);
  if (text === "true") return "Yes";
  if (text === "false") return "No";
  return text;
}

export function studentFullName(data: StudentReportData): string {
  return `${data.student.firstName || ""} ${data.student.lastName || ""}`.trim() || `Student STU-${data.student.adminStudentId}`;
}

export function reportFileName(data: StudentReportData): string {
  const name = studentFullName(data)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${name || "Student"}-Profile-Report-${new Date(data.generatedAt).toISOString().slice(0, 10)}.pdf`;
}

// ---------------------------------------------------------------------------
// Fonts
// ---------------------------------------------------------------------------

let fontCache: Promise<Record<string, string>> | null = null;

async function toBase64(url: string): Promise<string> {
  const buffer = await (await fetch(url)).arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
  }
  return btoa(binary);
}

function loadFonts() {
  fontCache ??= (async () => {
    const entries = await Promise.all(
      Object.entries({
        "DMSans-Regular.ttf": dmSansRegularUrl,
        "DMSans-SemiBold.ttf": dmSansSemiBoldUrl,
        "Lora-Regular.ttf": loraRegularUrl,
        "PlayfairDisplay-Bold.ttf": playfairBoldUrl,
      }).map(async ([name, url]) => [name, await toBase64(url)] as const),
    );
    return Object.fromEntries(entries);
  })().catch((err) => {
    fontCache = null;
    throw err;
  });
  return fontCache;
}

/** Warm the jsPDF chunk and font files so generation is instant when the user clicks. */
export function preloadReportAssets() {
  void import("jspdf").catch(() => {});
  void loadFonts().catch(() => {});
}

// ---------------------------------------------------------------------------
// Layout engine
// ---------------------------------------------------------------------------

type FontKind = "sans" | "sansBold" | "serif" | "display";

/** A slice of content with a known height. Cards are paginated row by row. */
interface Row {
  h: number;
  draw: (x: number, y: number, w: number) => void;
  /** Avoid ending a page right after this row (used for labels and headings) */
  keepWithNext?: boolean;
}

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_X = 44;
const TOP = 44;
const FOOTER_H = 36;
const BOTTOM = PAGE_H - FOOTER_H - 18;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const CARD_PAD = 16;
/** Cards up to this tall move to a new page whole rather than splitting */
const KEEP_TOGETHER_H = 340;

class ReportWriter {
  y = TOP;

  constructor(readonly doc: JsPDF) {
    this.paintPage();
  }

  // --- primitives ---------------------------------------------------------

  font(kind: FontKind, size: number, color: RGB = C.foreground) {
    const map: Record<FontKind, [string, string]> = {
      sans: ["DMSans", "normal"],
      sansBold: ["DMSans", "bold"],
      serif: ["Lora", "normal"],
      display: ["Playfair", "bold"],
    };
    this.doc.setFont(...map[kind]);
    this.doc.setFontSize(size);
    this.doc.setTextColor(...color);
  }

  wrap(text: string, width: number, kind: FontKind, size: number): string[] {
    this.font(kind, size);
    return this.doc.splitTextToSize(text, width) as string[];
  }

  text(text: string | string[], x: number, y: number, kind: FontKind, size: number, color: RGB = C.foreground, opts: any = {}) {
    this.font(kind, size, color);
    this.doc.text(text, x, y, { baseline: "top", ...opts });
  }

  width(text: string, kind: FontKind, size: number, charSpace = 0) {
    this.font(kind, size);
    return this.doc.getTextWidth(text) + charSpace * text.length;
  }

  rect(x: number, y: number, w: number, h: number, fill: RGB, radius = 0, stroke?: RGB) {
    this.doc.setFillColor(...fill);
    if (stroke) {
      this.doc.setDrawColor(...stroke);
      this.doc.setLineWidth(0.75);
    }
    const style = stroke ? "FD" : "F";
    if (radius > 0) this.doc.roundedRect(x, y, w, h, radius, radius, style);
    else this.doc.rect(x, y, w, h, style);
  }

  line(x1: number, y1: number, x2: number, y2: number, color: RGB = C.border, width = 0.75) {
    this.doc.setDrawColor(...color);
    this.doc.setLineWidth(width);
    this.doc.line(x1, y1, x2, y2);
  }

  /** Rounded status pill; returns its width. */
  pill(label: string, x: number, y: number, style: PillStyle, align: "left" | "right" = "left") {
    const size = 7.5;
    const w = this.width(label, "sansBold", size, 0.2) + 14;
    const left = align === "right" ? x - w : x;
    this.rect(left, y, w, 15, style.bg, 7.5);
    this.text(label, left + 7, y + 3.9, "sansBold", size, style.fg, { charSpace: 0.2 });
    return w;
  }

  /** Small uppercase label used above values and table columns. */
  eyebrow(label: string, x: number, y: number, color: RGB = C.mutedForeground, opts: any = {}) {
    this.text(label.toUpperCase(), x, y, "sansBold", 7, color, { charSpace: 0.6, ...opts });
  }

  // --- pagination -----------------------------------------------------------

  paintPage() {
    this.rect(0, 0, PAGE_W, PAGE_H, C.background);
  }

  newPage() {
    this.doc.addPage();
    this.paintPage();
    this.y = TOP;
  }

  ensure(h: number) {
    if (this.y + h > BOTTOM && this.y > TOP) this.newPage();
  }

  /**
   * Headings are queued rather than drawn, and placed by the next card() once it
   * knows whether it starts on a new page - so a heading never ends up alone
   * at the bottom of a page.
   */
  pendingHeadings: { h: number; draw: () => void }[] = [];

  flushHeadings() {
    for (const hd of this.pendingHeadings) hd.draw();
    this.pendingHeadings = [];
  }

  /** Draw rows inside a card, splitting the card across pages where needed. */
  card(rows: Row[], { fill = C.card, stroke = C.border as RGB | undefined, pad = CARD_PAD, gap = 12 } = {}) {
    const innerX = MARGIN_X + pad;
    const innerW = CONTENT_W - pad * 2;

    // Short cards are never split: move the whole card to the next page instead.
    // Long cards need at least their leading keep-together rows to fit.
    const total = rows.reduce((s, r) => s + r.h, 0) + pad * 2;
    let lead = pad * 2;
    for (const r of rows) {
      lead += r.h;
      if (!r.keepWithNext) break;
    }
    const firstChunk = total <= KEEP_TOGETHER_H ? total : lead;
    const headingH = this.pendingHeadings.reduce((s, hd) => s + hd.h, 0);
    if (this.y + headingH + firstChunk > BOTTOM && this.y > TOP) this.newPage();
    this.flushHeadings();

    let i = 0;
    while (i < rows.length) {
      const available = BOTTOM - this.y - pad * 2;
      let j = i;
      let used = 0;
      while (j < rows.length && used + rows[j].h <= available) used += rows[j++].h;

      // Don't end a segment right after a heading/label; pull it onto the next page
      if (j < rows.length) {
        let k = j;
        while (k > i && rows[k - 1].keepWithNext) k--;
        if (k === i && this.y > TOP) {
          this.newPage();
          continue;
        }
        if (k > i) j = k;
      }
      if (j === i) j = i + 1; // a single row taller than a page; draw it rather than loop forever
      used = rows.slice(i, j).reduce((s, r) => s + r.h, 0);

      const segH = used + pad * 2;
      this.rect(MARGIN_X, this.y, CONTENT_W, segH, fill, 8, stroke);
      let cy = this.y + pad;
      for (let k = i; k < j; k++) {
        rows[k].draw(innerX, cy, innerW);
        cy += rows[k].h;
      }
      this.y += segH;
      i = j;
      if (i < rows.length) this.newPage();
    }
    this.y += gap;
  }

  // --- reusable row builders --------------------------------------------------

  space(h: number): Row {
    return { h, draw: () => {} };
  }

  divider(pad = 10): Row {
    return { h: pad * 2, draw: (x, y, w) => this.line(x, y + pad, x + w, y + pad) };
  }

  /** Paragraph text, one row per line so long passages can break across pages. */
  paragraph(text: string, width: number, { kind = "serif" as FontKind, size = 9.5, color = C.foreground, leading = 1.5, indent = 0 } = {}): Row[] {
    const lineH = size * leading;
    const lines = text
      .split(/\r?\n/)
      .flatMap((p) => (p.trim() === "" ? [""] : this.wrap(p, width - indent, kind, size)));
    return lines.map((line) => ({
      h: lineH,
      draw: (x: number, y: number) => this.text(line, x + indent, y + (lineH - size) / 2, kind, size, color),
    }));
  }

  labelledParagraph(label: string, text: string, width: number): Row[] {
    return [
      { h: 13, keepWithNext: true, draw: (x, y) => this.eyebrow(label, x, y) },
      ...this.paragraph(text, width),
      this.space(8),
    ];
  }

  /** Two-column grid of label/value pairs. Long values take the full width. */
  fieldGrid(items: { label: string; value: string }[], width: number): Row[] {
    const rows: Row[] = [];
    const colGap = 20;
    const colW = (width - colGap) / 2;
    const valueSize = 10;
    const lineH = valueSize * 1.45;

    const block = (item: { label: string; value: string }, w: number) => {
      const empty = !item.value;
      const lines = empty ? ["Not provided"] : this.wrap(item.value, w, "sans", valueSize);
      return { item, empty, lines, h: 13 + lines.length * lineH + 12 };
    };
    const drawBlock = (b: ReturnType<typeof block>, x: number, y: number) => {
      this.text(b.item.label, x, y, "sans", 8.5, C.mutedForeground);
      this.text(b.lines, x, y + 13, "sans", valueSize, b.empty ? C.mutedForeground : C.foreground, { lineHeightFactor: 1.45 });
    };

    let pending: { label: string; value: string } | null = null;
    const flush = () => {
      if (!pending) return;
      const b = block(pending, colW);
      rows.push({ h: b.h, draw: (x, y) => drawBlock(b, x, y) });
      pending = null;
    };

    for (const item of items) {
      const long = item.value.length > 90 || item.value.includes("\n");
      if (long) {
        flush();
        rows.push({ h: 13, keepWithNext: true, draw: (x, y) => this.text(item.label, x, y, "sans", 8.5, C.mutedForeground) });
        rows.push(...this.paragraph(item.value, width, { kind: "sans", size: valueSize, leading: 1.45 }));
        rows.push(this.space(12));
      } else if (pending) {
        const a = block(pending, colW);
        const b = block(item, colW);
        rows.push({
          h: Math.max(a.h, b.h),
          draw: (x, y) => {
            drawBlock(a, x, y);
            drawBlock(b, x + colW + colGap, y);
          },
        });
        pending = null;
      } else {
        pending = item;
      }
    }
    flush();
    return rows;
  }

  sectionHeading(title: string, subtitle?: string) {
    this.pendingHeadings.push({
      h: 40,
      draw: () => {
        if (this.y > TOP) this.y += 10;
        this.rect(MARGIN_X, this.y + 3, 3, 15, C.terracotta, 1.5);
        this.text(title, MARGIN_X + 12, this.y, "sansBold", 15);
        if (subtitle) {
          const w = this.width(title, "sansBold", 15);
          this.text(subtitle, MARGIN_X + 12 + w + 8, this.y + 4.5, "sans", 9, C.mutedForeground);
        }
        this.y += 30;
      },
    });
  }

  /** Small heading; `after` draws extras (count pills etc.) beside it at the final y. */
  subHeading(title: string, after?: (x: number, y: number) => void) {
    this.pendingHeadings.push({
      h: 20,
      draw: () => {
        this.text(title, MARGIN_X, this.y, "sansBold", 10.5, C.foreground);
        after?.(MARGIN_X + this.width(title, "sansBold", 10.5) + 8, this.y);
        this.y += 20;
      },
    });
  }

  emptyCard(message: string) {
    this.card(this.paragraph(message, CONTENT_W - CARD_PAD * 2, { kind: "sans", size: 9.5, color: C.mutedForeground }), { fill: C.card });
  }
}

// ---------------------------------------------------------------------------
// Report sections
// ---------------------------------------------------------------------------

function drawHeader(w: ReportWriter, data: StudentReportData) {
  const { doc } = w;
  const s = data.student;

  // Brand bar
  w.text("Synergasia", MARGIN_X, w.y, "display", 20);
  w.eyebrow("Student Profile Report", PAGE_W - MARGIN_X, w.y + 2, C.mutedForeground, { align: "right" });
  w.text(`Generated ${fmtDate(data.generatedAt)}`, PAGE_W - MARGIN_X, w.y + 13, "sans", 8.5, C.mutedForeground, { align: "right" });
  w.y += 36;
  w.line(MARGIN_X, w.y, PAGE_W - MARGIN_X, w.y);
  w.y += 26;

  // Student identity
  w.rect(MARGIN_X, w.y, 28, 3, C.terracotta, 1.5);
  w.y += 12;
  const nameLines = w.wrap(studentFullName(data), CONTENT_W, "sansBold", 26);
  w.text(nameLines, MARGIN_X, w.y, "sansBold", 26, C.foreground, { lineHeightFactor: 1.15 });
  w.y += nameLines.length * 30 + 4;

  const meta = [`STU-${s.adminStudentId}`, s.email, s.counselorName ? `Counselor: ${s.counselorName}` : null].filter(Boolean).join("   ·   ");
  w.text(meta, MARGIN_X, w.y, "sans", 9.5, C.mutedForeground);
  w.y += 20;

  const status = PROFILE_STATUS[s.profileStatus || "incomplete"] ?? PROFILE_STATUS.incomplete;
  w.pill(status.label, MARGIN_X, w.y, status.pill);
  w.y += 30;
  doc.setProperties({
    title: `${studentFullName(data)} – Student Profile Report`,
    subject: "Student profile report",
    author: "Synergasia",
    creator: "Synergasia",
  });
}

function drawStats(w: ReportWriter, data: StudentReportData, opts: ReportOptions) {
  const selectedFields = data.profileSections
    .filter((s) => opts.profileSectionIds.includes(s.id))
    .flatMap((s) => s.fields);
  const tiles: { value: string; label: string; bg: RGB; fg: RGB }[] = [];
  if (selectedFields.length) {
    const filled = selectedFields.filter((f) => formatFieldValue(f)).length;
    tiles.push({ value: `${Math.round((filled / selectedFields.length) * 100)}%`, label: `Profile complete (${filled}/${selectedFields.length})`, bg: C.sky, fg: C.info });
  }
  if (opts.activities) {
    const done = data.activities.filter((a) => a.status === "completed").length;
    tiles.push({ value: String(data.activities.length), label: `Activities (${done} completed)`, bg: C.sage, fg: C.success });
  }
  if (opts.universities) {
    tiles.push({ value: String(data.universities.length), label: "Shortlisted universities", bg: C.peach, fg: C.terracottaDark });
  }
  if (opts.tasks) {
    const open = data.tasks.filter((t) => t.status !== "complete").length;
    tiles.push({ value: String(open), label: `Open tasks (of ${data.tasks.length})`, bg: C.lavender, fg: C.violet });
  }
  if (!tiles.length) return;

  const gap = 10;
  const tileW = (CONTENT_W - gap * (tiles.length - 1)) / tiles.length;
  tiles.forEach((t, i) => {
    const x = MARGIN_X + i * (tileW + gap);
    w.rect(x, w.y, tileW, 58, t.bg, 8);
    w.text(t.value, x + 14, w.y + 11, "sansBold", 19, t.fg);
    w.text(w.wrap(t.label, tileW - 28, "sans", 8)[0], x + 14, w.y + 38, "sans", 8, C.foreground);
  });
  w.y += 58 + 22;
}

function drawOverview(w: ReportWriter, data: StudentReportData) {
  const s = data.student;
  w.sectionHeading("Basic Information");
  w.card(
    w.fieldGrid(
      [
        { label: "Full name", value: studentFullName(data) },
        { label: "Email", value: s.email || "" },
        { label: "Student ID", value: `STU-${s.adminStudentId}` },
        { label: "Assigned counselor", value: s.counselorName || "No counselor assigned" },
        { label: "Profile status", value: (PROFILE_STATUS[s.profileStatus || ""] ?? PROFILE_STATUS.incomplete).label.replace("Profile ", "") },
        { label: "Member since", value: fmtDate(s.createdAt) },
        { label: "Last activity", value: fmtDate(s.lastActivity) },
      ],
      CONTENT_W - CARD_PAD * 2,
    ),
  );
}

function drawProfileSections(w: ReportWriter, sections: ReportProfileSection[]) {
  w.sectionHeading("Profile Information");
  for (const section of sections) {
    const filled = section.fields.filter((f) => formatFieldValue(f)).length;
    const header: Row = {
      h: 30,
      keepWithNext: true,
      draw: (x, y, width) => {
        w.text(section.name, x, y, "sansBold", 11.5);
        w.text(`${filled} of ${section.fields.length} completed`, x + width, y + 2, "sans", 8.5, C.mutedForeground, { align: "right" });
        w.line(x, y + 21, x + width, y + 21);
      },
    };
    const body = section.fields.length
      ? w.fieldGrid(section.fields.map((f) => ({ label: f.label, value: formatFieldValue(f) })), CONTENT_W - CARD_PAD * 2)
      : w.paragraph("No fields have been configured for this section.", CONTENT_W - CARD_PAD * 2, { kind: "sans", color: C.mutedForeground });
    w.card([header, { ...w.space(4), keepWithNext: true }, ...body]);
  }
}

function activityCardRows(w: ReportWriter, a: ReportActivity, includeFeedback: boolean): Row[] {
  const innerW = CONTENT_W - CARD_PAD * 2;
  const status = ACTIVITY_STATUS[a.status || "planned"] ?? ACTIVITY_STATUS.planned;
  const statusW = w.width(status.label, "sansBold", 7.5, 0.2) + 14;
  const titleLines = w.wrap(a.title, innerW - statusW - 12, "sansBold", 12);
  const rows: Row[] = [
    {
      h: titleLines.length * 16 + 4,
      draw: (x, y, width) => {
        w.text(titleLines, x, y, "sansBold", 12, C.foreground, { lineHeightFactor: 1.33 });
        w.pill(status.label, x + width, y, status.pill, "right");
      },
    },
  ];

  const sub = [a.position, a.organization].filter(Boolean).join(" at ");
  if (sub) rows.push(...w.paragraph(sub, innerW, { kind: "sans", size: 9.5, color: C.mutedForeground, leading: 1.4 }));

  let dates = "";
  if (a.startDate && a.endDate) dates = `${fmtDate(a.startDate, false)} – ${fmtDate(a.endDate, false)}`;
  else if (a.startDate && a.status === "planned") dates = `Starting ${fmtDate(a.startDate, false)}`;
  else if (a.startDate && a.status === "completed") dates = `Started ${fmtDate(a.startDate, false)}`;
  else if (a.startDate) dates = `${fmtDate(a.startDate, false)} – Present`;
  else if (a.endDate) dates = `Until ${fmtDate(a.endDate, false)}`;
  const commitment = [a.hours ? `${a.hours} hrs/week` : null, a.weeks ? `${a.weeks} weeks` : null].filter(Boolean).join(", ");
  const facts = [dates, commitment].filter(Boolean).join("   ·   ");
  if (facts) rows.push(...w.paragraph(facts, innerW, { kind: "sans", size: 8.5, color: C.mutedForeground, leading: 1.5 }));
  rows.push(w.divider(8));
  rows.forEach((r) => (r.keepWithNext = true)); // keep the card header with its first detail

  const details: [string, string | null | undefined][] = [
    ["Description", a.description],
    ["Responsibilities", a.responsibilities],
    ["What I learned", a.learning],
    ["Achievements", a.achievements],
    ["Awards", a.awards],
    ["Skills", a.skills],
  ];
  const present = details.filter(([, v]) => v && v.trim());
  for (const [label, value] of present) rows.push(...w.labelledParagraph(label, value!.trim(), innerW));
  if (!present.length) rows.push(...w.paragraph("No further details recorded.", innerW, { kind: "sans", size: 9, color: C.mutedForeground }));

  if (includeFeedback && a.feedback.length) {
    // Feedback rows paint their own peach background so the block survives page breaks
    const pad = 12;
    const shade = (row: Row): Row => ({
      ...row,
      draw: (x, y, width) => {
        w.rect(x, y, width, row.h, C.peach);
        w.rect(x, y, 2.5, row.h, C.terracotta);
        row.draw(x, y, width);
      },
    });
    rows.push(w.space(4));
    a.feedback.forEach((f, idx) => {
      const head: Row = {
        h: 14 + (idx === 0 ? pad : 6),
        keepWithNext: true,
        draw: (x, y) => w.eyebrow(`Counselor feedback · ${f.counselorName} · ${fmtDate(f.createdAt)}`, x + pad + 2, y + (idx === 0 ? pad : 6), C.terracottaDark),
      };
      rows.push(shade(head));
      rows.push(...w.paragraph(f.feedback, innerW - pad * 2, { size: 9.5, indent: pad + 2 }).map(shade));
    });
    rows.push(shade(w.space(pad - 4)));
  }
  return rows;
}

function drawActivities(w: ReportWriter, activities: ReportActivity[], includeFeedback: boolean) {
  w.sectionHeading("Activities", `${activities.length} recorded`);
  if (!activities.length) return w.emptyCard("No activities have been recorded yet.");

  const order = Object.keys(ACTIVITY_TYPES);
  const types = Array.from(new Set(activities.map((a) => a.type))).sort((a, b) => order.indexOf(a) - order.indexOf(b));
  for (const type of types) {
    const group = activities.filter((a) => a.type === type);
    const meta = ACTIVITY_TYPES[type] ?? { label: titleCase(type), pill: PILL.neutral };
    w.subHeading(meta.label, (x, y) => w.pill(String(group.length), x, y - 1, meta.pill));
    for (const a of group) w.card(activityCardRows(w, a, includeFeedback));
  }
}

function tableRows<T>(
  w: ReportWriter,
  items: T[],
  columns: { header: string; width: number; render: (item: T, x: number, y: number, colW: number) => void; height: (item: T, colW: number) => number }[],
): Row[] {
  const innerW = CONTENT_W - CARD_PAD * 2;
  const total = columns.reduce((s, c) => s + c.width, 0);
  const widths = columns.map((c) => (c.width / total) * innerW);
  const xs = widths.map((_, i) => widths.slice(0, i).reduce((s, v) => s + v, 0));
  const colPad = 10;

  const header: Row = {
    h: 22,
    keepWithNext: true,
    draw: (x, y, width) => {
      columns.forEach((c, i) => w.eyebrow(c.header, x + xs[i], y));
      w.line(x, y + 15, x + width, y + 15);
    },
  };
  const body = items.map((item, idx): Row => {
    const h = Math.max(...columns.map((c, i) => c.height(item, widths[i] - colPad))) + 16;
    return {
      h,
      draw: (x, y, width) => {
        columns.forEach((c, i) => c.render(item, x + xs[i], y + 8, widths[i] - colPad));
        if (idx < items.length - 1) w.line(x, y + h, x + width, y + h, C.muted);
      },
    };
  });
  return [header, ...body];
}

function drawUniversities(w: ReportWriter, universities: ReportUniversity[]) {
  w.sectionHeading("University Shortlist", `${universities.length} universities`);
  if (!universities.length) return w.emptyCard("No universities have been shortlisted yet.");

  for (const category of ["reach", "target", "safety"] as const) {
    const group = universities
      .filter((u) => u.category === category)
      .sort((a, b) => (a.ranking ?? Infinity) - (b.ranking ?? Infinity));
    if (!group.length) continue;
    const meta = UNI_CATEGORY[category];
    w.subHeading(`${meta.label} Universities`, (x, y) => {
      const pw = w.pill(String(group.length), x, y - 1, meta.pill);
      w.text(meta.blurb, x + pw + 8, y + 1.5, "sans", 8.5, C.mutedForeground);
    });

    const nameLines = (u: ReportUniversity, colW: number) => w.wrap(u.name, colW, "sansBold", 10);
    const simple = (get: (u: ReportUniversity) => string) => ({
      render: (u: ReportUniversity, x: number, y: number, colW: number) => {
        const v = get(u);
        w.text(w.wrap(v || "—", colW, "sans", 9), x, y, "sans", 9, v ? C.foreground : C.mutedForeground, { lineHeightFactor: 1.4 });
      },
      height: (u: ReportUniversity, colW: number) => w.wrap(get(u) || "—", colW, "sans", 9).length * 12.6,
    });
    w.card(
      tableRows(w, group, [
        {
          header: "University",
          width: 3.2,
          render: (u, x, y, colW) => {
            const lines = nameLines(u, colW);
            w.text(lines, x, y, "sansBold", 10, C.foreground, { lineHeightFactor: 1.35 });
            if (u.website) {
              w.font("sans", 8, C.info);
              const label = u.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
              w.doc.textWithLink(label, x, y + lines.length * 13.5 + 1, { url: u.website, baseline: "top" });
            }
          },
          height: (u, colW) => nameLines(u, colW).length * 13.5 + (u.website ? 12 : 0),
        },
        { header: "Location", width: 2.2, ...simple((u) => u.location || "") },
        { header: "Ranking", width: 1, ...simple((u) => (u.ranking ? `#${u.ranking}` : "")) },
        { header: "Admission", width: 1.1, ...simple((u) => u.admissionRate || "") },
        { header: "Tuition", width: 1.4, ...simple((u) => u.tuitionFee || "") },
      ]),
    );
  }
}

function drawTasks(w: ReportWriter, tasks: ReportTask[]) {
  const open = tasks.filter((t) => t.status !== "complete");
  w.sectionHeading("Tasks", `${open.length} open · ${tasks.length - open.length} complete`);
  if (!tasks.length) return w.emptyCard("No tasks have been assigned yet.");

  const due = (t: ReportTask) => (t.dueDate ? new Date(t.dueDate).getTime() : Infinity);
  const sorted = [...open.sort((a, b) => due(a) - due(b)), ...tasks.filter((t) => t.status === "complete")];
  const titleBlock = (t: ReportTask, colW: number) => ({
    title: w.wrap(t.title, colW, "sansBold", 10),
    desc: t.description ? w.wrap(t.description, colW, "sans", 8.5) : [],
  });
  w.card(
    tableRows(w, sorted, [
      {
        header: "Task",
        width: 5,
        render: (t, x, y, colW) => {
          const b = titleBlock(t, colW);
          w.text(b.title, x, y, "sansBold", 10, C.foreground, { lineHeightFactor: 1.35 });
          if (b.desc.length) w.text(b.desc, x, y + b.title.length * 13.5 + 1, "sans", 8.5, C.mutedForeground, { lineHeightFactor: 1.4 });
        },
        height: (t, colW) => {
          const b = titleBlock(t, colW);
          return b.title.length * 13.5 + b.desc.length * 11.9 + (b.desc.length ? 1 : 0);
        },
      },
      {
        header: "Status",
        width: 1.6,
        render: (t, x, y) => {
          const s = TASK_STATUS[t.status || "pending"] ?? TASK_STATUS.pending;
          w.pill(s.label, x, y - 1, s.pill);
        },
        height: () => 14,
      },
      {
        header: "Due",
        width: 1.6,
        render: (t, x, y) => {
          const overdue = t.status !== "complete" && t.dueDate && new Date(t.dueDate).getTime() < Date.now();
          const label = t.status === "complete" && t.completedAt ? `Done ${fmtDate(t.completedAt)}` : fmtDate(t.dueDate) || "No due date";
          w.text(label, x, y, "sans", 9, overdue ? C.terracottaDark : t.dueDate || t.completedAt ? C.foreground : C.mutedForeground);
        },
        height: () => 12,
      },
    ]),
  );
}

function drawDocuments(w: ReportWriter, documents: ReportDocument[]) {
  w.sectionHeading("Documents", `${documents.length} on file`);
  if (!documents.length) return w.emptyCard("No documents have been uploaded yet.");

  const cell = (get: (d: ReportDocument) => string, kind: FontKind = "sans", size = 9) => ({
    render: (d: ReportDocument, x: number, y: number, colW: number) =>
      w.text(w.wrap(get(d), colW, kind, size), x, y, kind, size, C.foreground, { lineHeightFactor: 1.4 }),
    height: (d: ReportDocument, colW: number) => w.wrap(get(d), colW, kind, size).length * size * 1.4,
  });
  w.card(
    tableRows(w, documents, [
      { header: "Document", width: 4, ...cell((d) => d.title, "sansBold", 10) },
      { header: "Type", width: 2, ...cell((d) => titleCase(d.documentType)) },
      { header: "Uploaded by", width: 1.6, ...cell((d) => titleCase(d.uploadedBy)) },
      { header: "Date", width: 1.4, ...cell((d) => fmtDate(d.createdAt)) },
    ]),
  );
}

function drawFooters(w: ReportWriter, data: StudentReportData) {
  const pages = w.doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    w.doc.setPage(i);
    const y = PAGE_H - FOOTER_H;
    w.line(MARGIN_X, y, PAGE_W - MARGIN_X, y);
    w.text("Synergasia", MARGIN_X, y + 10, "display", 9, C.foreground);
    const brandW = w.width("Synergasia", "display", 9);
    w.text(`   ·   ${studentFullName(data)}   ·   Confidential`, MARGIN_X + brandW, y + 11, "sans", 8, C.mutedForeground);
    w.text(`Page ${i} of ${pages}`, PAGE_W - MARGIN_X, y + 11, "sans", 8, C.mutedForeground, { align: "right" });
  }
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

export async function buildStudentReportPdf(data: StudentReportData, opts: ReportOptions): Promise<Blob> {
  const [{ jsPDF }, fonts] = await Promise.all([import("jspdf"), loadFonts()]);
  const doc = new jsPDF({ unit: "pt", format: "a4", compress: true });
  for (const [file, base64] of Object.entries(fonts)) doc.addFileToVFS(file, base64);
  doc.addFont("DMSans-Regular.ttf", "DMSans", "normal");
  doc.addFont("DMSans-SemiBold.ttf", "DMSans", "bold");
  doc.addFont("Lora-Regular.ttf", "Lora", "normal");
  doc.addFont("PlayfairDisplay-Bold.ttf", "Playfair", "bold");

  const w = new ReportWriter(doc);
  drawHeader(w, data);
  drawStats(w, data, opts);

  if (opts.overview) drawOverview(w, data);
  const sections = data.profileSections.filter((s) => opts.profileSectionIds.includes(s.id));
  if (sections.length) drawProfileSections(w, sections);
  if (opts.activities) drawActivities(w, data.activities, opts.activityFeedback);
  if (opts.universities) drawUniversities(w, data.universities);
  if (opts.tasks) drawTasks(w, data.tasks);
  if (opts.documents) drawDocuments(w, data.documents);

  drawFooters(w, data);
  return doc.output("blob");
}

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------

type SaveTarget = { kind: "picker"; handle: any } | { kind: "download" };

/**
 * Ask where to save before doing any work. Must run straight from the click
 * handler: browsers only open the native save dialog during a user gesture.
 * Returns null if the user cancelled the dialog.
 */
export async function chooseSaveTarget(suggestedName: string): Promise<SaveTarget | null> {
  const picker = (window as any).showSaveFilePicker;
  if (typeof picker !== "function") return { kind: "download" };
  try {
    const handle = await picker({
      suggestedName,
      types: [{ description: "PDF document", accept: { "application/pdf": [".pdf"] } }],
    });
    return { kind: "picker", handle };
  } catch (err: any) {
    if (err?.name === "AbortError") return null;
    // Blocked (e.g. inside an iframe) - fall back to a regular download
    return { kind: "download" };
  }
}

export async function saveBlob(target: SaveTarget, blob: Blob, fileName: string) {
  if (target.kind === "picker") {
    const writable = await target.handle.createWritable();
    await writable.write(blob);
    await writable.close();
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

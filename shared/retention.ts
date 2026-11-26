import { addMonths } from "date-fns";

// How long an archived account can be restored before its personal details are cleared.
export const ARCHIVE_RETENTION_MONTHS = 6;

export function purgeDate(archivedAt: Date | string): Date {
  return addMonths(new Date(archivedAt), ARCHIVE_RETENTION_MONTHS);
}

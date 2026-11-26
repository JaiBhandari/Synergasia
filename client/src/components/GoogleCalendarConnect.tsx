import { useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AlertTriangle, ArrowLeftRight, CalendarCheck, CalendarPlus, ChevronDown, RefreshCw, Unlink } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

export interface GoogleCalendarStatus {
  configured: boolean;
  connected: boolean;
  googleEmail: string | null;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
}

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

export const GOOGLE_STATUS_KEY = ["/api/google-calendar/status"];

export function useGoogleCalendarStatus() {
  return useQuery<GoogleCalendarStatus>({ queryKey: GOOGLE_STATUS_KEY });
}

// Read-only events from the user's other Google calendars within [timeMin, timeMax)
export function useGoogleCalendarEvents(timeMin: Date, timeMax: Date, enabled: boolean) {
  const params = new URLSearchParams({ timeMin: timeMin.toISOString(), timeMax: timeMax.toISOString() });
  return useQuery<GoogleCalendarEvent[]>({
    queryKey: [`/api/google-calendar/events?${params}`],
    enabled,
    staleTime: 60_000,
  });
}

// Google all-day events use exclusive "YYYY-MM-DD" end dates; parse them as local dates.
export function googleEventStart(event: GoogleCalendarEvent): Date {
  return event.allDay ? new Date(`${event.start}T00:00:00`) : new Date(event.start);
}

export function startConnect() {
  const params = new URLSearchParams({
    returnTo: window.location.pathname,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "",
  });
  window.location.href = `/api/google-calendar/connect?${params}`;
}

export default function GoogleCalendarConnect() {
  const { data: status } = useGoogleCalendarStatus();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  // Report the result of the OAuth round trip, then strip the query parameter
  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get("googleCalendar");
    if (!result) return;
    url.searchParams.delete("googleCalendar");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    if (result === "connected") {
      toast({ title: "Google Calendar connected", description: "Your planner events are syncing to the \"Synergasia\" calendar." });
      queryClient.invalidateQueries({ queryKey: GOOGLE_STATUS_KEY });
    } else if (result === "error") {
      toast({ title: "Could not connect Google Calendar", description: "Please try again.", variant: "destructive" });
    }
  }, [toast, queryClient]);

  const disconnect = useMutation({
    mutationFn: () => apiRequest("/api/google-calendar/disconnect", "POST"),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: GOOGLE_STATUS_KEY });
      toast({ title: "Google Calendar disconnected", description: "The Synergasia calendar was removed from your Google account." });
    },
    onError: () => toast({ title: "Could not disconnect Google Calendar", variant: "destructive" }),
  });

  // Disconnect the current account (removing its Synergasia calendar), then pick another
  const switchAccount = useMutation({
    mutationFn: () => apiRequest("/api/google-calendar/disconnect", "POST"),
    onSuccess: startConnect,
    onError: () => toast({ title: "Could not switch Google account", variant: "destructive" }),
  });

  const resync = useMutation({
    mutationFn: () => apiRequest("/api/google-calendar/resync", "POST"),
    onSuccess: () => {
      toast({ title: "Sync started", description: "Your planner events are being sent to Google Calendar." });
      setTimeout(() => queryClient.invalidateQueries({ queryKey: GOOGLE_STATUS_KEY }), 3000);
    },
    onError: () => toast({ title: "Could not sync Google Calendar", variant: "destructive" }),
  });

  if (!status?.configured) return null;

  if (!status.connected) {
    return (
      <Button variant="outline" onClick={startConnect} data-testid="button-connect-google-calendar">
        <CalendarPlus className="mr-2 h-4 w-4" />
        Connect Google Calendar
      </Button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" data-testid="button-google-calendar-menu">
          {status.lastSyncError ? (
            <AlertTriangle className="mr-2 h-4 w-4 text-amber-600" />
          ) : (
            <CalendarCheck className="mr-2 h-4 w-4 text-green-600" />
          )}
          Google Calendar
          <ChevronDown className="ml-2 h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel className="font-normal">
          <div className="text-sm font-medium">Syncing to Google Calendar</div>
          {status.googleEmail && <div className="text-xs text-muted-foreground truncate">{status.googleEmail}</div>}
          {status.lastSyncError ? (
            <div className="mt-2 text-xs text-amber-700">{status.lastSyncError}</div>
          ) : status.lastSyncedAt ? (
            <div className="mt-1 text-xs text-muted-foreground">
              Last synced {new Date(status.lastSyncedAt).toLocaleString()}
            </div>
          ) : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {status.lastSyncError?.includes("reconnect") ? (
          <DropdownMenuItem onClick={startConnect}>
            <CalendarPlus className="mr-2 h-4 w-4" />
            Reconnect
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem onClick={() => resync.mutate()} disabled={resync.isPending}>
            <RefreshCw className="mr-2 h-4 w-4" />
            Sync now
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => switchAccount.mutate()} disabled={switchAccount.isPending}>
          <ArrowLeftRight className="mr-2 h-4 w-4" />
          Switch Google account
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => disconnect.mutate()}
          disabled={disconnect.isPending}
          className="text-red-600 focus:text-red-600"
        >
          <Unlink className="mr-2 h-4 w-4" />
          Disconnect
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Shown to counselors/admins: whether events they add to a student's planner reach the
// student's Google Calendar.
export function StudentGoogleCalendarBadge({ studentId }: { studentId: number | string }) {
  const { data } = useQuery<{ configured: boolean; connected: boolean }>({
    queryKey: [`/api/students/${studentId}/google-calendar`],
  });
  if (!data?.configured) return null;
  return data.connected ? (
    <span
      className="inline-flex items-center gap-1 text-xs text-green-700"
      title="Events in this planner are synced to the student's Google Calendar"
      data-testid="student-google-calendar-connected"
    >
      <CalendarCheck className="h-3.5 w-3.5" />
      Syncs to Google Calendar
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-xs text-gray-500" data-testid="student-google-calendar-disconnected">
      <CalendarPlus className="h-3.5 w-3.5" />
      Google Calendar not connected
    </span>
  );
}

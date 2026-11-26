import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Activity, Building2, CheckSquare, FileDown, FileText, Loader2, MessageSquare, User, UserCircle } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import {
  buildStudentReportPdf,
  chooseSaveTarget,
  formatFieldValue,
  preloadReportAssets,
  reportFileName,
  saveBlob,
  type ReportOptions,
  type StudentReportData,
} from "@/lib/studentReport";

interface StudentReportButtonProps {
  /** Internal student id (students.id), not the admin-facing STU number */
  studentId: number | undefined;
  className?: string;
}

/** "Create Report" button plus the dialog for choosing what goes into the PDF. */
export default function StudentReportButton({ studentId, className }: StudentReportButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="outline"
        className={className}
        disabled={!studentId}
        onClick={() => setOpen(true)}
        onMouseEnter={preloadReportAssets}
        data-testid="button-create-report"
      >
        <FileDown className="w-4 h-4 mr-2" />
        Create Report
      </Button>
      {studentId && <StudentReportDialog studentId={studentId} open={open} onOpenChange={setOpen} />}
    </>
  );
}

function StudentReportDialog({ studentId, open, onOpenChange }: { studentId: number; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { toast } = useToast();
  const [generating, setGenerating] = useState(false);

  const { data, isLoading, error } = useQuery<StudentReportData>({
    queryKey: [`/api/students/${studentId}/report-data`],
    enabled: open,
    staleTime: 0,
  });

  const [options, setOptions] = useState<ReportOptions>({
    overview: true,
    profileSectionIds: [],
    activities: true,
    activityFeedback: true,
    universities: true,
    tasks: false,
    documents: false,
  });

  // Select every profile section by default once we know which ones this student has
  const sectionKey = data?.profileSections.map((s) => s.id).join(",");
  useEffect(() => {
    if (data) setOptions((o) => ({ ...o, profileSectionIds: data.profileSections.map((s) => s.id) }));
  }, [sectionKey]);

  useEffect(() => {
    if (open) preloadReportAssets();
  }, [open]);

  const set = (patch: Partial<ReportOptions>) => setOptions((o) => ({ ...o, ...patch }));
  const toggleSection = (id: number, on: boolean) =>
    setOptions((o) => ({
      ...o,
      profileSectionIds: on ? [...o.profileSectionIds, id] : o.profileSectionIds.filter((s) => s !== id),
    }));

  const allSectionIds = data?.profileSections.map((s) => s.id) ?? [];
  const allProfileOn = allSectionIds.length > 0 && allSectionIds.every((id) => options.profileSectionIds.includes(id));
  const someProfileOn = options.profileSectionIds.length > 0;
  const feedbackCount = useMemo(() => data?.activities.reduce((n, a) => n + a.feedback.length, 0) ?? 0, [data]);

  const nothingSelected =
    !options.overview && !someProfileOn && !options.activities && !options.universities && !options.tasks && !options.documents;
  const everythingSelected =
    options.overview && allProfileOn && options.activities && options.activityFeedback && options.universities && options.tasks && options.documents;

  const setAll = (on: boolean) =>
    setOptions({
      overview: on,
      profileSectionIds: on ? allSectionIds : [],
      activities: on,
      activityFeedback: on,
      universities: on,
      tasks: on,
      documents: on,
    });

  const handleGenerate = async () => {
    if (!data) return;
    const fileName = reportFileName(data);
    // Open the save dialog first, while the click still counts as a user gesture
    const target = await chooseSaveTarget(fileName);
    if (!target) return;

    setGenerating(true);
    try {
      const blob = await buildStudentReportPdf(data, options);
      await saveBlob(target, blob, fileName);
      toast({
        title: "Report saved",
        description: target.kind === "picker" ? `${fileName} was saved to your device.` : `${fileName} was downloaded.`,
      });
      onOpenChange(false);
    } catch (err: any) {
      console.error("Failed to create report:", err);
      toast({ title: "Couldn't create report", description: err?.message || "Please try again.", variant: "destructive" });
    } finally {
      setGenerating(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !generating && onOpenChange(o)}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] flex flex-col" data-testid="dialog-create-report">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="w-5 h-5" />
            Create Profile Report
          </DialogTitle>
          <DialogDescription>
            Choose what to include. The report is saved as a PDF to your device.
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="flex items-center justify-center py-12 text-muted-foreground">
            <Loader2 className="w-5 h-5 mr-2 animate-spin" />
            Loading profile...
          </div>
        ) : error || !data ? (
          <div className="py-8 text-center text-sm text-destructive">
            {(error as Error)?.message || "Couldn't load this student's profile."}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto -mx-6 px-6 space-y-1">
            <div className="flex items-center justify-between pb-2">
              <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Sections</span>
              <button
                type="button"
                className="text-xs font-medium text-muted-foreground hover:text-foreground underline-offset-4 hover:underline"
                onClick={() => setAll(!everythingSelected)}
                data-testid="button-report-toggle-all"
              >
                {everythingSelected ? "Clear all" : "Select all"}
              </button>
            </div>

            <OptionRow
              id="overview"
              icon={<UserCircle className="w-4 h-4" />}
              label="Basic information"
              hint="Name, email, student ID, counselor and status"
              checked={options.overview}
              onChange={(v) => set({ overview: v })}
            />

            <OptionRow
              id="profile"
              icon={<User className="w-4 h-4" />}
              label="Profile field information"
              hint={allSectionIds.length ? `${allSectionIds.length} sections` : "No profile sections configured"}
              checked={allProfileOn ? true : someProfileOn ? "indeterminate" : false}
              disabled={!allSectionIds.length}
              onChange={(v) => set({ profileSectionIds: v ? allSectionIds : [] })}
            />
            {data.profileSections.length > 0 && (
              <div className="ml-7 border-l border-border pl-3 space-y-1">
                {data.profileSections.map((section) => {
                  const filled = section.fields.filter((f) => formatFieldValue(f)).length;
                  return (
                    <OptionRow
                      key={section.id}
                      id={`section-${section.id}`}
                      label={section.name}
                      hint={`${filled} of ${section.fields.length} fields completed`}
                      checked={options.profileSectionIds.includes(section.id)}
                      onChange={(v) => toggleSection(section.id, v)}
                      compact
                    />
                  );
                })}
              </div>
            )}

            <OptionRow
              id="activities"
              icon={<Activity className="w-4 h-4" />}
              label="Activities"
              hint={`${data.activities.length} recorded`}
              checked={options.activities}
              onChange={(v) => set({ activities: v })}
            />
            <div className="ml-7 border-l border-border pl-3">
              <OptionRow
                id="activity-feedback"
                icon={<MessageSquare className="w-3.5 h-3.5" />}
                label="Include counselor feedback"
                hint={`${feedbackCount} comment${feedbackCount === 1 ? "" : "s"}`}
                checked={options.activities && options.activityFeedback}
                disabled={!options.activities}
                onChange={(v) => set({ activityFeedback: v })}
                compact
              />
            </div>

            <OptionRow
              id="universities"
              icon={<Building2 className="w-4 h-4" />}
              label="University shortlist"
              hint={`${data.universities.length} universities across reach, target and safety`}
              checked={options.universities}
              onChange={(v) => set({ universities: v })}
            />
            <OptionRow
              id="tasks"
              icon={<CheckSquare className="w-4 h-4" />}
              label="Tasks"
              hint={`${data.tasks.filter((t) => t.status !== "complete").length} open, ${data.tasks.filter((t) => t.status === "complete").length} complete`}
              checked={options.tasks}
              onChange={(v) => set({ tasks: v })}
            />
            <OptionRow
              id="documents"
              icon={<FileText className="w-4 h-4" />}
              label="Documents list"
              hint={`${data.documents.length} on file (names only, not the files themselves)`}
              checked={options.documents}
              onChange={(v) => set({ documents: v })}
            />
          </div>
        )}

        <DialogFooter className="pt-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={generating}>
            Cancel
          </Button>
          <Button onClick={handleGenerate} disabled={!data || nothingSelected || generating} data-testid="button-generate-report">
            {generating ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <FileDown className="w-4 h-4 mr-2" />}
            {generating ? "Creating..." : "Create & Save PDF"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function OptionRow({
  id,
  icon,
  label,
  hint,
  checked,
  disabled,
  onChange,
  compact,
}: {
  id: string;
  icon?: React.ReactNode;
  label: string;
  hint?: string;
  checked: boolean | "indeterminate";
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  compact?: boolean;
}) {
  const inputId = `report-option-${id}`;
  return (
    <label
      htmlFor={inputId}
      className={`flex items-start gap-3 rounded-lg px-2 ${compact ? "py-1.5" : "py-2.5"} ${
        disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer hover:bg-accent/60"
      }`}
    >
      <Checkbox
        id={inputId}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(v) => onChange(v === true)}
        className="mt-0.5"
        data-testid={`checkbox-report-${id}`}
      />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 text-sm font-medium text-foreground">
          {icon && <span className="text-muted-foreground">{icon}</span>}
          {label}
        </div>
        {hint && <p className="text-xs text-muted-foreground mt-0.5">{hint}</p>}
      </div>
    </label>
  );
}

import { Link, useLocation } from "wouter";
import { CalendarDays, ChevronDown, LogOut, User as UserIcon } from "lucide-react";
import Sidebar, { getNavItems } from "./Sidebar";
import NotificationDropdown from "./NotificationDropdown";
import { Toaster } from "@/components/ui/toaster";
import { SidebarProvider, SidebarInset, SidebarTrigger } from "@/components/ui/sidebar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { User } from "@shared/schema";
import { useResponsive } from "@/hooks/useResponsive";

interface LayoutProps {
  user: User;
  children: React.ReactNode;
}

const PORTAL_LABELS: Record<string, string> = {
  developer: "Developer Portal",
  admin: "Administration",
  counselor: "Counselor Portal",
  student: "Student Portal",
};

export default function Layout({ user, children }: LayoutProps) {
  const { sidebarMode } = useResponsive();
  const [location] = useLocation();

  const navItems = getNavItems(user.role);
  // Longest matching prefix wins, so detail pages (e.g. /admin/students/12) resolve to their section
  const currentItem = navItems
    .filter((item) => item.path === "/" ? location === "/" : location === item.path || location.startsWith(`${item.path}/`))
    .sort((a, b) => b.path.length - a.path.length)[0];
  const profileItem = navItems.find((item) => item.label === "Profile");

  const pageTitle = location === "/"
    ? `Welcome back, ${user.firstName ?? ""}`.trim()
    : currentItem?.label ?? PORTAL_LABELS[user.role];

  const today = new Date().toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  const initials = `${user.firstName?.[0] ?? ""}${user.lastName?.[0] ?? ""}`;
  const showNotifications = user.role === "admin" || user.role === "counselor" || user.role === "student";

  return (
    <SidebarProvider defaultOpen={true}>
      <div className="flex h-screen w-full bg-background overflow-hidden" data-testid="layout-container">
        <Sidebar user={user} />

        <SidebarInset className="flex flex-1 flex-col h-screen overflow-hidden">
          {/* Top Bar */}
          <header
            className="flex h-14 sm:h-16 flex-shrink-0 items-center gap-3 border-b border-border/60 bg-background/85 px-4 sm:px-6 lg:px-8 backdrop-blur supports-[backdrop-filter]:bg-background/70"
            data-testid="layout-header"
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              {sidebarMode === 'offcanvas' && (
                <>
                  <SidebarTrigger
                    className="h-9 w-9 flex-shrink-0 rounded-lg border border-border/70 bg-card hover:bg-accent"
                    data-testid="sidebar-trigger"
                  />
                  <span className="hidden sm:block h-6 w-px bg-border" aria-hidden="true" />
                </>
              )}
              <div className="min-w-0">
                <p
                  className="hidden sm:flex items-center gap-1.5 font-ui text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground [@media(max-height:500px)]:hidden"
                  data-testid="welcome-message"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-terracotta" aria-hidden="true" />
                  {PORTAL_LABELS[user.role]}
                </p>
                <h2
                  className="truncate font-ui text-base sm:text-lg font-semibold leading-tight tracking-tight text-foreground"
                  data-testid="page-title"
                >
                  {pageTitle}
                </h2>
              </div>
            </div>

            <div className="flex flex-shrink-0 items-center gap-2 sm:gap-3" data-testid="header-actions">
              <div className="hidden xl:flex h-9 items-center gap-2 rounded-full border border-border/70 bg-card px-3.5 font-ui text-sm text-muted-foreground" data-testid="header-date">
                <CalendarDays className="h-4 w-4" />
                {today}
              </div>

              {showNotifications && (
                <NotificationDropdown className="h-9 w-9 rounded-full border border-border/70 bg-card p-0 hover:bg-accent" />
              )}

              <span className="hidden sm:block h-6 w-px bg-border" aria-hidden="true" />

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    className="flex items-center gap-2.5 rounded-full p-0.5 md:pr-2.5 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    data-testid="user-info"
                  >
                    <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-[#141413]" data-testid="user-avatar">
                      <span className="font-ui text-xs font-medium text-[hsl(40,33%,97%)]">{initials}</span>
                    </span>
                    <span className="hidden md:flex flex-col items-start text-left leading-tight">
                      <span className="max-w-[10rem] truncate font-ui text-sm font-medium text-foreground" data-testid="user-name">
                        {user.firstName} {user.lastName}
                      </span>
                      <span className="font-ui text-xs capitalize text-muted-foreground">{user.role}</span>
                    </span>
                    <ChevronDown className="hidden md:block h-4 w-4 text-muted-foreground" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56 font-ui">
                  <DropdownMenuLabel className="font-normal">
                    <p className="truncate text-sm font-medium text-foreground">{user.firstName} {user.lastName}</p>
                    <p className="text-xs capitalize text-muted-foreground">{user.role}</p>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {profileItem && (
                    <DropdownMenuItem asChild>
                      <Link href={profileItem.path} className="cursor-pointer" data-testid="header-profile-link">
                        <UserIcon className="mr-2 h-4 w-4" />
                        Profile
                      </Link>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    className="cursor-pointer"
                    onSelect={() => { window.location.href = '/api/logout'; }}
                    data-testid="header-logout"
                  >
                    <LogOut className="mr-2 h-4 w-4" />
                    Log out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>

          {/* Content Area */}
          <main className="flex-1 overflow-y-auto p-6 bg-background" data-testid="main-content">
            {children}
          </main>
        </SidebarInset>
      </div>

      <Toaster />
    </SidebarProvider>
  );
}

"use client"

import {
  ArrowLeftIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronsUpDownIcon,
  LogOutIcon,
  type LucideIcon,
  MenuIcon,
  MoonIcon,
  PanelLeftIcon,
  SearchIcon,
  SettingsIcon,
  SunIcon,
  XIcon,
} from "lucide-react"
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from "motion/react"
import { type ReactElement, type ReactNode, useId, useState } from "react"
import { Avatar, AvatarFallback } from "@proply/ui/components/avatar"
import {
  Breadcrumb,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
} from "@proply/ui/components/breadcrumb"
import { Button } from "@proply/ui/components/button"
import { Kbd } from "@proply/ui/components/kbd"
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "@proply/ui/components/menu"
import {
  Tooltip,
  TooltipPopup,
  TooltipProvider,
  TooltipTrigger,
} from "@proply/ui/components/tooltip"
import { cn } from "@proply/ui/lib/utils"

export type ShellTone =
  | "orange"
  | "teal"
  | "cyan"
  | "violet"
  | "rose"
  | "info"
  | "success"
  | "warning"

export interface ShellWorkspace {
  id: string
  name: string
  subtitle: string
  initials: string
  tone: ShellTone
}

export interface ShellNavItem {
  id: string
  label: string
  icon: LucideIcon
  count?: number
}

export interface ShellNavGroup {
  id: string
  label: string
  items: ShellNavItem[]
  defaultOpen?: boolean
}

export interface ShellUser {
  name: string
  email: string
  role?: string
  initials: string
}

export interface ShellBackAction {
  label: string
  onClick: () => void
}

export interface AppShellProps {
  workspaces: ShellWorkspace[]
  activeWorkspaceId: string
  onWorkspaceChange: (id: string) => void
  workspaceMenuLabel?: string
  backAction?: ShellBackAction
  sidebarKey?: string
  contentKey?: string
  primaryNav?: ShellNavItem[]
  navGroups: ShellNavGroup[]
  activeNavId: string
  onNavigate: (id: string) => void
  onSettingsOpen?: () => void
  user: ShellUser
  breadcrumbs: string[]
  onSearchOpen?: () => void
  headerActions?: ReactNode
  darkMode?: boolean
  onToggleDarkMode?: () => void
  defaultCollapsed?: boolean
  children: ReactNode
  className?: string
}

const SHELL_SPRING = { type: "spring", stiffness: 420, damping: 36 } as const
const WIDTH_SPRING = { type: "spring", stiffness: 380, damping: 38 } as const
const EASE_OUT = [0.23, 1, 0.32, 1] as const
const SIDEBAR_WIDTH_EXPANDED = 248
const SIDEBAR_WIDTH_COLLAPSED = 60

const tileClasses: Record<ShellTone, string> = {
  orange: "bg-orange-700",
  teal: "bg-teal-700",
  cyan: "bg-cyan-700",
  violet: "bg-violet-600",
  rose: "bg-rose-700",
  info: "bg-blue-600",
  success: "bg-emerald-700",
  warning: "bg-amber-700",
}

function SidebarRow({
  collapsed,
  label,
  tip,
  children,
}: {
  collapsed: boolean
  label: string
  tip?: ReactNode
  children: (props: { "aria-label"?: string }) => ReactElement
}): ReactElement {
  return (
    <Tooltip disabled={!collapsed}>
      <TooltipTrigger render={children({ "aria-label": collapsed ? label : undefined })} />
      <TooltipPopup side="right" sideOffset={10}>
        {tip ?? label}
      </TooltipPopup>
    </Tooltip>
  )
}

function SidebarLabel({
  collapsed,
  children,
  className,
}: {
  collapsed: boolean
  children: ReactNode
  className?: string
}): ReactElement {
  return (
    <span
      aria-hidden={collapsed || undefined}
      className={cn(
        "min-w-0 truncate transition-[opacity,translate] duration-200",
        collapsed && "pointer-events-none -translate-x-1 opacity-0",
        className,
      )}
    >
      {children}
    </span>
  )
}

interface SidebarContentProps {
  collapsed: boolean
  workspaces: ShellWorkspace[]
  activeWorkspaceId: string
  onWorkspaceChange: (id: string) => void
  workspaceMenuLabel: string
  backAction?: ShellBackAction
  sidebarKey: string
  primaryNav: ShellNavItem[]
  navGroups: ShellNavGroup[]
  activeNavId: string
  onNavigate: (id: string) => void
  onSettingsOpen?: () => void
  user: ShellUser
  onSearchOpen?: () => void
  darkMode?: boolean
  onToggleDarkMode?: () => void
  onClose?: () => void
}

function SidebarContent({
  collapsed,
  workspaces,
  activeWorkspaceId,
  onWorkspaceChange,
  workspaceMenuLabel,
  backAction,
  sidebarKey,
  primaryNav,
  navGroups,
  activeNavId,
  onNavigate,
  onSettingsOpen,
  user,
  onSearchOpen,
  darkMode,
  onToggleDarkMode,
  onClose,
}: SidebarContentProps): ReactElement {
  const [closedGroups, setClosedGroups] = useState<string[]>([])
  const pillId = useId()
  const activeWorkspace =
    workspaces.find((workspace) => workspace.id === activeWorkspaceId) ?? workspaces[0]

  const toggleGroup = (groupId: string) => {
    setClosedGroups((current) =>
      current.includes(groupId) ? current.filter((id) => id !== groupId) : [...current, groupId],
    )
  }

  const rowClasses =
    "group/row relative flex h-8 w-full cursor-pointer items-center gap-2.5 overflow-hidden rounded-lg px-2.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"

  const renderNavItem = (item: ShellNavItem) => {
    const isActive = activeNavId === item.id
    const Icon = item.icon
    return (
      <SidebarRow collapsed={collapsed} key={item.id} label={item.label}>
        {(accessibilityProps) => (
          <button
            {...accessibilityProps}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              rowClasses,
              isActive ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => {
              onNavigate(item.id)
              onClose?.()
            }}
            type="button"
          >
            {isActive ? (
              <motion.span
                className="absolute inset-0 rounded-lg bg-background shadow-xs/5 ring-1 ring-border dark:bg-accent dark:ring-0"
                layoutId={`${sidebarKey}-nav-pill`}
                transition={SHELL_SPRING}
              />
            ) : (
              <span className="absolute inset-0 rounded-lg transition-colors group-hover/row:bg-accent" />
            )}
            <Icon className="relative size-4 shrink-0" />
            <SidebarLabel className="relative font-medium" collapsed={collapsed}>
              {item.label}
            </SidebarLabel>
            {item.count !== undefined && (
              <span
                aria-hidden={collapsed || undefined}
                className={cn(
                  "relative ms-auto rounded-full px-1.5 py-0.5 font-medium text-[11px] leading-none tabular-nums transition-opacity duration-200",
                  isActive ? "bg-muted text-foreground" : "text-muted-foreground",
                  collapsed && "opacity-0",
                )}
              >
                {item.count}
              </span>
            )}
          </button>
        )}
      </SidebarRow>
    )
  }

  return (
    <LayoutGroup id={`${pillId}-${sidebarKey}`}>
      <div className="flex h-full min-h-0 flex-col whitespace-nowrap">
        <AnimatePresence initial={false} mode="wait">
          <motion.div
            animate={{ opacity: 1, x: 0 }}
            className="flex min-h-0 flex-1 flex-col"
            exit={{ opacity: 0, x: backAction ? 8 : -8 }}
            initial={{ opacity: 0, x: backAction ? 8 : -8 }}
            key={sidebarKey}
            transition={{ duration: 0.15, ease: EASE_OUT }}
          >
            <div className="flex items-center gap-1 p-2">
              {backAction ? (
                <SidebarRow collapsed={collapsed} label={backAction.label}>
                  {(accessibilityProps) => (
                    <button
                      {...accessibilityProps}
                      className="flex h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5 overflow-hidden rounded-xl px-2 text-left text-muted-foreground text-sm outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => {
                        backAction.onClick()
                        onClose?.()
                      }}
                      type="button"
                    >
                      <ArrowLeftIcon className="size-4 shrink-0" />
                      <SidebarLabel className="font-medium" collapsed={collapsed}>
                        {backAction.label}
                      </SidebarLabel>
                    </button>
                  )}
                </SidebarRow>
              ) : (
                activeWorkspace && (
                  <Menu>
                    <MenuTrigger
                      aria-label={`${workspaceMenuLabel}: ${activeWorkspace.name}`}
                      className="flex h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5 overflow-hidden rounded-xl px-1.5 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-accent"
                    >
                      <span
                        className={cn(
                          "flex size-7 shrink-0 items-center justify-center rounded-lg font-semibold text-[11px] text-white",
                          tileClasses[activeWorkspace.tone],
                        )}
                      >
                        {activeWorkspace.initials}
                      </span>
                      <span
                        className={cn(
                          "flex min-w-0 flex-1 flex-col transition-opacity duration-200",
                          collapsed && "opacity-0",
                        )}
                      >
                        <span className="truncate font-medium text-sm leading-tight">
                          {activeWorkspace.name}
                        </span>
                        <span className="truncate text-muted-foreground text-xs leading-tight">
                          {activeWorkspace.subtitle}
                        </span>
                      </span>
                      <ChevronsUpDownIcon
                        className={cn(
                          "size-4 shrink-0 text-muted-foreground",
                          collapsed && "opacity-0",
                        )}
                      />
                    </MenuTrigger>
                    <MenuPopup align="start" className="w-60">
                      <MenuGroup>
                        <MenuGroupLabel>{workspaceMenuLabel}</MenuGroupLabel>
                        <MenuRadioGroup
                          onValueChange={(value) => onWorkspaceChange(value)}
                          value={activeWorkspaceId}
                        >
                          {workspaces.map((workspace) => (
                            <MenuRadioItem key={workspace.id} value={workspace.id}>
                              <span className="flex min-w-0 items-center gap-2">
                                <span
                                  className={cn(
                                    "size-2 shrink-0 rounded-full",
                                    tileClasses[workspace.tone],
                                  )}
                                />
                                <span className="truncate">{workspace.name}</span>
                                <span className="ms-auto truncate text-muted-foreground text-xs">
                                  {workspace.subtitle}
                                </span>
                              </span>
                            </MenuRadioItem>
                          ))}
                        </MenuRadioGroup>
                      </MenuGroup>
                    </MenuPopup>
                  </Menu>
                )
              )}
              {onClose && (
                <Button
                  aria-label="Close navigation"
                  onClick={onClose}
                  size="icon-sm"
                  variant="ghost"
                >
                  <XIcon />
                </Button>
              )}
            </div>

            {!backAction && onSearchOpen && (
              <div className="px-2 pb-2">
                <SidebarRow
                  collapsed={collapsed}
                  label="Search"
                  tip={
                    <span>
                      Search <Kbd className="ms-1">⌘K</Kbd>
                    </span>
                  }
                >
                  {(accessibilityProps) => (
                    <button
                      {...accessibilityProps}
                      className={cn(
                        rowClasses,
                        "border bg-background text-muted-foreground shadow-xs/5 hover:text-foreground dark:bg-input/32",
                        collapsed &&
                          "border-transparent bg-transparent shadow-none dark:bg-transparent",
                      )}
                      onClick={() => {
                        onSearchOpen()
                        onClose?.()
                      }}
                      type="button"
                    >
                      <SearchIcon className="size-4 shrink-0" />
                      <SidebarLabel collapsed={collapsed}>Search</SidebarLabel>
                      <Kbd className={cn("ms-auto transition-opacity", collapsed && "opacity-0")}>
                        ⌘K
                      </Kbd>
                    </button>
                  )}
                </SidebarRow>
              </div>
            )}

            <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 [scrollbar-width:thin]">
              {primaryNav.length > 0 && (
                <nav aria-label="Primary" className="mb-3 flex flex-col gap-0.5">
                  {primaryNav.map(renderNavItem)}
                </nav>
              )}

              <div className="flex flex-col gap-3 pb-4">
                {navGroups.map((group) => {
                  const isOpen = collapsed || !closedGroups.includes(group.id)
                  return (
                    <div className="flex flex-col gap-0.5" key={group.id}>
                      {!collapsed && (
                        <button
                          aria-expanded={isOpen}
                          className="flex h-6 cursor-pointer items-center gap-1 rounded-md px-2 font-medium text-[11px] text-muted-foreground uppercase tracking-wider outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                          onClick={() => toggleGroup(group.id)}
                          type="button"
                        >
                          <ChevronDownIcon
                            className={cn(
                              "size-3 transition-transform duration-150",
                              !isOpen && "-rotate-90",
                            )}
                          />
                          <span className="truncate">{group.label}</span>
                        </button>
                      )}
                      {isOpen && (
                        <nav aria-label={group.label} className="flex flex-col gap-0.5">
                          {group.items.map(renderNavItem)}
                        </nav>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          </motion.div>
        </AnimatePresence>

        <div className="border-t border-sidebar-border p-2">
          <Menu>
            <MenuTrigger
              aria-label={`Account: ${user.name}`}
              className="flex h-10 w-full cursor-pointer items-center gap-2.5 overflow-hidden rounded-xl px-1.5 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-accent"
            >
              <Avatar className="[--avatar-size:--spacing(7)] shrink-0">
                <AvatarFallback className="bg-primary font-semibold text-[11px] text-primary-foreground">
                  {user.initials}
                </AvatarFallback>
              </Avatar>
              <span
                className={cn(
                  "flex min-w-0 flex-1 flex-col transition-opacity duration-200",
                  collapsed && "opacity-0",
                )}
              >
                <span className="truncate font-medium text-xs leading-tight">{user.name}</span>
                <span className="truncate text-muted-foreground text-[11px] leading-tight">
                  {user.role ?? user.email}
                </span>
              </span>
              <ChevronsUpDownIcon
                className={cn("size-3.5 shrink-0 text-muted-foreground", collapsed && "opacity-0")}
              />
            </MenuTrigger>
            <MenuPopup align="start" className="w-56" side="top">
              <MenuGroup>
                <MenuGroupLabel>{user.email}</MenuGroupLabel>
                {onToggleDarkMode && (
                  <MenuItem onClick={onToggleDarkMode}>
                    {darkMode ? <SunIcon /> : <MoonIcon />}
                    {darkMode ? "Light appearance" : "Dark appearance"}
                  </MenuItem>
                )}
                {onSettingsOpen && (
                  <MenuItem onClick={onSettingsOpen}>
                    <SettingsIcon />
                    Workspace settings
                  </MenuItem>
                )}
              </MenuGroup>
              <MenuSeparator />
              <MenuItem variant="destructive">
                <LogOutIcon />
                Sign out
              </MenuItem>
            </MenuPopup>
          </Menu>
        </div>
      </div>
    </LayoutGroup>
  )
}

export function AppShell({
  workspaces,
  activeWorkspaceId,
  onWorkspaceChange,
  workspaceMenuLabel = "Branches",
  backAction,
  sidebarKey = "workspace",
  contentKey,
  primaryNav = [],
  navGroups,
  activeNavId,
  onNavigate,
  onSettingsOpen,
  user,
  breadcrumbs,
  onSearchOpen,
  headerActions,
  darkMode,
  onToggleDarkMode,
  defaultCollapsed = false,
  children,
  className,
}: AppShellProps): ReactElement {
  const [collapsed, setCollapsed] = useState(defaultCollapsed)
  const [mobileOpen, setMobileOpen] = useState(false)

  const sidebarProps: SidebarContentProps = {
    collapsed,
    workspaces,
    activeWorkspaceId,
    onWorkspaceChange,
    workspaceMenuLabel,
    backAction,
    sidebarKey,
    primaryNav,
    navGroups,
    activeNavId,
    onNavigate,
    onSettingsOpen,
    user,
    onSearchOpen,
    darkMode,
    onToggleDarkMode,
  }

  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider>
        <div
          className={cn(
            "relative flex h-dvh w-full overflow-hidden bg-sidebar text-foreground",
            className,
          )}
        >
          <motion.aside
            animate={{ width: collapsed ? SIDEBAR_WIDTH_COLLAPSED : SIDEBAR_WIDTH_EXPANDED }}
            className="hidden h-full shrink-0 flex-col overflow-hidden lg:flex"
            initial={false}
            transition={WIDTH_SPRING}
          >
            <SidebarContent {...sidebarProps} />
          </motion.aside>

          <AnimatePresence>
            {mobileOpen && (
              <>
                <motion.div
                  animate={{ opacity: 1 }}
                  className="fixed inset-0 z-40 bg-black/32 backdrop-blur-xs lg:hidden"
                  exit={{ opacity: 0 }}
                  initial={{ opacity: 0 }}
                  onClick={() => setMobileOpen(false)}
                  transition={{ duration: 0.16 }}
                />
                <motion.div
                  animate={{ x: 0 }}
                  className="fixed inset-y-0 left-0 z-50 w-72 border-r bg-sidebar shadow-xl lg:hidden"
                  exit={{ x: "-100%" }}
                  initial={{ x: "-100%" }}
                  transition={SHELL_SPRING}
                >
                  <SidebarContent
                    {...sidebarProps}
                    collapsed={false}
                    onClose={() => setMobileOpen(false)}
                  />
                </motion.div>
              </>
            )}
          </AnimatePresence>

          <div className="flex min-w-0 flex-1 flex-col lg:py-2 lg:pe-2">
            <main className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background lg:rounded-2xl lg:border lg:shadow-xs/5">
              <header className="flex h-13 shrink-0 items-center gap-2 border-b px-3 lg:px-4">
                <Button
                  aria-label="Open navigation"
                  className="lg:hidden"
                  onClick={() => setMobileOpen(true)}
                  size="icon-sm"
                  variant="ghost"
                >
                  <MenuIcon />
                </Button>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        aria-expanded={!collapsed}
                        aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                        className="hidden lg:inline-flex"
                        onClick={() => setCollapsed((current) => !current)}
                        size="icon-sm"
                        variant="ghost"
                      />
                    }
                  >
                    <PanelLeftIcon />
                  </TooltipTrigger>
                  <TooltipPopup>{collapsed ? "Expand sidebar" : "Collapse sidebar"}</TooltipPopup>
                </Tooltip>
                <span className="h-4 w-px bg-border" />
                <Breadcrumb className="min-w-0 flex-1">
                  <BreadcrumbList className="flex-nowrap gap-1.5 sm:gap-1.5">
                    {breadcrumbs.map((crumb, index) => {
                      const isLast = index === breadcrumbs.length - 1
                      return (
                        <motion.li
                          className={cn(
                            "flex min-w-0 items-center gap-1.5",
                            !isLast && "hidden sm:flex",
                          )}
                          key={`${index}-${crumb}`}
                          layout="position"
                        >
                          {isLast ? (
                            <AnimatePresence initial={false} mode="popLayout">
                              <motion.span
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -6 }}
                                initial={{ opacity: 0, y: 6 }}
                                key={crumb}
                                transition={SHELL_SPRING}
                              >
                                <BreadcrumbPage className="truncate font-medium">
                                  {crumb}
                                </BreadcrumbPage>
                              </motion.span>
                            </AnimatePresence>
                          ) : (
                            <>
                              <BreadcrumbLink
                                className="truncate"
                                href="#"
                                onClick={(event) => event.preventDefault()}
                              >
                                {crumb}
                              </BreadcrumbLink>
                              <ChevronRightIcon
                                aria-hidden
                                className="size-3.5 shrink-0 text-muted-foreground/60"
                              />
                            </>
                          )}
                        </motion.li>
                      )
                    })}
                  </BreadcrumbList>
                </Breadcrumb>
                {headerActions && (
                  <div className="flex shrink-0 items-center gap-1.5">{headerActions}</div>
                )}
              </header>
              <div className="min-h-0 flex-1 overflow-y-auto">
                <motion.div
                  animate={{ opacity: 1, y: 0 }}
                  className="min-h-full"
                  initial={{ opacity: 0, y: 4 }}
                  key={contentKey ?? activeNavId}
                  transition={{ duration: 0.16, ease: EASE_OUT }}
                >
                  {children}
                </motion.div>
              </div>
            </main>
          </div>
        </div>
      </TooltipProvider>
    </MotionConfig>
  )
}

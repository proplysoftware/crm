"use client"

import {
  ArrowLeftIcon,
  ChevronRightIcon,
  LifeBuoyIcon,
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
import {
  createContext,
  type ReactElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useState,
} from "react"
import { createPortal } from "react-dom"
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
  MenuLinkItem,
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
  icon?: LucideIcon
  items: ShellNavItem[]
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

export interface ShellMenuLink {
  label: string
  href: string
  icon: LucideIcon
}

export interface ShellTopAction {
  id: string
  label: string
  icon: LucideIcon
  count?: number
  active?: boolean
  onClick: () => void
}

export interface ShellDetailNav {
  id: string
  label: string
  groups: ShellNavGroup[]
  backAction: ShellBackAction
}

export interface AppShellProps {
  workspaces: ShellWorkspace[]
  activeWorkspaceId: string
  onWorkspaceChange: (id: string) => void
  workspaceMenuLabel?: string
  contentKey?: string
  primaryNav?: ShellNavItem[]
  navGroups: ShellNavGroup[]
  detailNav?: ShellDetailNav
  activeNavId: string
  onNavigate: (id: string) => void
  onSettingsOpen?: () => void
  onHelpOpen?: () => void
  onSignOut?: () => void
  menuLinks?: ShellMenuLink[]
  topActions?: ShellTopAction[]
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
const PANEL_TWEEN = { duration: 0.12, ease: [0.23, 1, 0.32, 1] } as const
const EASE_OUT = [0.23, 1, 0.32, 1] as const

const SHELL_LAYOUT = {
  railWidth: 60,
  panelWidth: 248,
  panelGap: 8,
  settingsWidth: 248,
  panelShift: 10,
  topBarHeight: 52,
  tooltipOffset: 12,
  tooltipDelayMs: 350,
  maxBadgeCount: 99,
} as const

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

const focusRing = "outline-none focus-visible:ring-2 focus-visible:ring-ring"
const activePill = "absolute inset-0 bg-sidebar-accent"

function groupContains(group: ShellNavGroup, navId: string): boolean {
  return group.items.some((item) => item.id === navId)
}

function formatCount(count: number): string {
  return count > SHELL_LAYOUT.maxBadgeCount ? `${SHELL_LAYOUT.maxBadgeCount}+` : String(count)
}

function RailTip({
  label,
  hint,
  side = "right",
  children,
}: {
  label: string
  hint?: ReactNode
  side?: "right" | "bottom"
  children: ReactElement
}): ReactElement {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipPopup side={side} sideOffset={SHELL_LAYOUT.tooltipOffset}>
        <span className="flex items-center gap-2">
          <span className="font-medium">{label}</span>
          {hint}
        </span>
      </TooltipPopup>
    </Tooltip>
  )
}

interface RailButtonProps {
  label: string
  icon: LucideIcon
  hint?: ReactNode
  selected?: boolean
  count?: number
  pillId?: string
  tipSide?: "right" | "bottom"
  onClick: () => void
}

function RailButton({
  label,
  icon: Icon,
  hint,
  selected = false,
  count,
  pillId,
  tipSide,
  onClick,
}: RailButtonProps): ReactElement {
  return (
    <RailTip hint={hint} label={label} side={tipSide}>
      <button
        aria-current={selected ? "page" : undefined}
        aria-label={label}
        className={cn(
          "group/rail relative flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-xl transition-colors",
          focusRing,
          selected
            ? "text-sidebar-accent-foreground"
            : "text-sidebar-foreground hover:text-sidebar-accent-foreground",
        )}
        onClick={onClick}
        type="button"
      >
        {selected && pillId ? (
          <motion.span
            className={cn(activePill, "rounded-xl")}
            layoutId={pillId}
            transition={SHELL_SPRING}
          />
        ) : (
          <span className="absolute inset-0 rounded-xl transition-colors group-hover/rail:bg-sidebar-accent" />
        )}
        <motion.span className="relative flex" whileTap={{ scale: 0.9 }}>
          <Icon className="size-[18px]" />
        </motion.span>
        {count !== undefined && count > 0 && (
          <span className="absolute -end-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 font-medium text-[10px] text-primary-foreground tabular-nums leading-none">
            {formatCount(count)}
          </span>
        )}
      </button>
    </RailTip>
  )
}

interface ShellPanelContextValue {
  host: HTMLElement | null
  claim: (title: string) => () => void
}

const ShellPanelContext = createContext<ShellPanelContextValue | null>(null)

export function useShellPanel(title: string): HTMLElement | null {
  const context = useContext(ShellPanelContext)
  const claim = context?.claim
  useEffect(() => claim?.(title), [claim, title])
  return context?.host ?? null
}

export function ShellPanel({
  title,
  children,
}: {
  title: string
  children: ReactNode
}): ReactElement | null {
  const host = useShellPanel(title)
  return host ? createPortal(children, host) : null
}

export function ShellPanelNav({
  label,
  items,
  activeId,
  onSelect,
}: {
  label: string
  items: ShellNavItem[]
  activeId: string
  onSelect: (id: string) => void
}): ReactElement {
  return (
    <nav aria-label={label} className="flex flex-col gap-0.5 px-2">
      {items.map((item) => {
        const isActive = activeId === item.id
        const Icon = item.icon
        return (
          <button
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "group/row relative flex h-8 w-full shrink-0 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-left text-sm",
              focusRing,
              isActive
                ? "font-medium text-sidebar-accent-foreground"
                : "text-sidebar-foreground hover:text-sidebar-accent-foreground",
            )}
            key={item.id}
            onClick={() => onSelect(item.id)}
            type="button"
          >
            {isActive ? (
              <motion.span
                className={cn(activePill, "rounded-lg")}
                layoutId="shell-panel-pill"
                transition={SHELL_SPRING}
              />
            ) : (
              <span className="absolute inset-0 rounded-lg transition-colors group-hover/row:bg-sidebar-accent" />
            )}
            <Icon className="relative size-4 shrink-0" />
            <span className="relative min-w-0 flex-1 truncate">{item.label}</span>
            {item.count !== undefined && (
              <span
                className={cn(
                  "relative rounded-full px-1.5 py-0.5 font-medium text-[11px] leading-none tabular-nums",
                  isActive ? "text-sidebar-accent-foreground" : "text-muted-foreground",
                )}
              >
                {item.count}
              </span>
            )}
          </button>
        )
      })}
    </nav>
  )
}

interface SidebarContentProps {
  collapsed: boolean
  onExpand: () => void
  workspaces: ShellWorkspace[]
  activeWorkspaceId: string
  onWorkspaceChange: (id: string) => void
  workspaceMenuLabel: string
  primaryNav: ShellNavItem[]
  navGroups: ShellNavGroup[]
  activeNavId: string
  onNavigate: (id: string) => void
  onSettingsOpen?: () => void
  onHelpOpen?: () => void
  panelTitle: string | null
  panelHostRef: (element: HTMLDivElement | null) => void
  part?: "both" | "rail" | "panel"
  onClose?: () => void
}

function SpacesSidebar({
  collapsed,
  onExpand,
  workspaces,
  activeWorkspaceId,
  onWorkspaceChange,
  workspaceMenuLabel,
  primaryNav,
  navGroups,
  activeNavId,
  onNavigate,
  onSettingsOpen,
  onHelpOpen,
  panelTitle,
  panelHostRef,
  part = "both",
  onClose,
}: SidebarContentProps): ReactElement {
  const scopeId = useId()
  const activeWorkspace =
    workspaces.find((workspace) => workspace.id === activeWorkspaceId) ?? workspaces[0]
  const panelOpen = !collapsed && panelTitle !== null

  const navigate = (id: string) => {
    onNavigate(id)
    onClose?.()
  }

  return (
    <LayoutGroup id={scopeId}>
      <div className="flex h-full min-h-0 whitespace-nowrap">
        {part !== "panel" && (
          <nav
            aria-label="Spaces"
            className="my-2 ms-2 flex shrink-0 flex-col items-center gap-1 rounded-2xl border bg-sidebar-accent pt-1.25 pb-1.5 shadow-xs/5"
            style={{ width: SHELL_LAYOUT.railWidth }}
          >
            {activeWorkspace && (
              <Menu>
                <RailTip
                  hint={<span className="text-muted-foreground">{workspaceMenuLabel}</span>}
                  label={activeWorkspace.name}
                >
                  <MenuTrigger
                    aria-label={`${workspaceMenuLabel}: ${activeWorkspace.name}`}
                    className={cn(
                      "flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-xl transition-colors hover:bg-sidebar-accent data-popup-open:bg-sidebar-accent",
                      focusRing,
                    )}
                  >
                    <AnimatePresence initial={false} mode="popLayout">
                      <motion.span
                        animate={{ opacity: 1, scale: 1 }}
                        className={cn(
                          "flex size-8 items-center justify-center rounded-lg font-semibold text-[11px] text-white shadow-xs/5",
                          tileClasses[activeWorkspace.tone],
                        )}
                        exit={{ opacity: 0, scale: 0.8 }}
                        initial={{ opacity: 0, scale: 0.8 }}
                        key={activeWorkspace.id}
                        transition={SHELL_SPRING}
                      >
                        {activeWorkspace.initials}
                      </motion.span>
                    </AnimatePresence>
                  </MenuTrigger>
                </RailTip>
                <MenuPopup align="start" className="w-64" side="right" sideOffset={8}>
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
            )}

            {primaryNav.length > 0 && (
              <>
                <span className="my-1 h-px w-6 shrink-0 bg-sidebar-border" />
                {primaryNav.map((item) => (
                  <RailButton
                    count={item.count}
                    icon={item.icon}
                    key={item.id}
                    label={item.label}
                    onClick={() => navigate(item.id)}
                    pillId={`${scopeId}-rail-pill`}
                    selected={activeNavId === item.id}
                  />
                ))}
              </>
            )}

            {navGroups.length > 0 && <span className="my-1 h-px w-6 shrink-0 bg-sidebar-border" />}

            <div className="flex min-h-0 flex-1 flex-col items-center gap-1 self-stretch overflow-y-auto overflow-x-hidden [scrollbar-width:none]">
              {navGroups.map((group) => {
                const firstItem = group.items[0]
                return (
                  <RailButton
                    hint={
                      group.items.length > 1 ? (
                        <span className="text-muted-foreground tabular-nums">
                          {group.items.length}
                        </span>
                      ) : undefined
                    }
                    icon={group.icon ?? firstItem?.icon ?? MenuIcon}
                    key={group.id}
                    label={group.label}
                    onClick={() => {
                      if (firstItem) navigate(firstItem.id)
                      onExpand()
                    }}
                    pillId={`${scopeId}-rail-pill`}
                    selected={groupContains(group, activeNavId)}
                  />
                )
              })}
            </div>

            {onSettingsOpen && (
              <RailButton
                icon={SettingsIcon}
                label="Settings"
                onClick={() => {
                  onSettingsOpen()
                  onClose?.()
                }}
              />
            )}
            {onHelpOpen && (
              <RailButton
                icon={LifeBuoyIcon}
                label="Help centre"
                onClick={() => {
                  onHelpOpen()
                  onClose?.()
                }}
              />
            )}
          </nav>
        )}

        {part !== "rail" && (
          <motion.div
            animate={{
              width: panelOpen ? SHELL_LAYOUT.panelWidth : SHELL_LAYOUT.panelGap,
              opacity: panelOpen ? 1 : 0,
            }}
            aria-hidden={!panelOpen || undefined}
            className="h-full min-h-0 shrink-0 overflow-hidden"
            initial={false}
            inert={!panelOpen || undefined}
            transition={WIDTH_SPRING}
          >
            <div
              className={cn("flex h-full min-h-0 flex-col", part === "both" && "py-2")}
              style={{ width: SHELL_LAYOUT.panelWidth }}
            >
              <div className="flex h-13 shrink-0 items-center gap-0.5 ps-4.5 pe-2">
                <AnimatePresence initial={false} mode="wait">
                  <motion.span
                    animate={{ opacity: 1, y: 0 }}
                    className="min-w-0 flex-1 truncate font-semibold text-sm"
                    exit={{ opacity: 0, y: -SHELL_LAYOUT.panelShift / 2 }}
                    initial={{ opacity: 0, y: SHELL_LAYOUT.panelShift / 2 }}
                    key={panelTitle ?? "none"}
                    transition={PANEL_TWEEN}
                  >
                    {panelTitle}
                  </motion.span>
                </AnimatePresence>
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
              <div
                className="mt-1 flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden text-foreground text-sm [scrollbar-width:thin]"
                ref={panelHostRef}
              />
            </div>
          </motion.div>
        )}
      </div>
    </LayoutGroup>
  )
}

interface SettingsSidebarProps {
  detailNav: ShellDetailNav
  activeNavId: string
  onNavigate: (id: string) => void
  user: ShellUser
  onClose?: () => void
}

function SettingsSidebar({
  detailNav,
  activeNavId,
  onNavigate,
  user,
  onClose,
}: SettingsSidebarProps): ReactElement {
  const scopeId = useId()

  return (
    <LayoutGroup id={scopeId}>
      <div
        className="flex h-full min-h-0 flex-col overflow-hidden whitespace-nowrap"
        style={{ width: SHELL_LAYOUT.settingsWidth }}
      >
        <div className="mt-2 flex h-13 shrink-0 items-center gap-1 px-2">
          <button
            className={cn(
              "group/row relative flex h-10 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-xl px-3 text-left text-sidebar-foreground text-sm transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
              focusRing,
            )}
            onClick={() => {
              detailNav.backAction.onClick()
              onClose?.()
            }}
            type="button"
          >
            <ArrowLeftIcon className="size-4 shrink-0 transition-transform duration-200 group-hover/row:-translate-x-0.5" />
            <span className="min-w-0 flex-1 truncate">{detailNav.backAction.label}</span>
          </button>
          {onClose && (
            <Button aria-label="Close navigation" onClick={onClose} size="icon-sm" variant="ghost">
              <XIcon />
            </Button>
          )}
        </div>

        <div className="flex h-8 shrink-0 items-center px-5 font-semibold text-base">
          {detailNav.label}
        </div>

        <div className="mt-2 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden px-2 pb-4 [scrollbar-width:thin]">
          {detailNav.groups.map((group) => (
            <nav aria-label={group.label} className="flex flex-col gap-0.5" key={group.id}>
              <span className="flex h-6 items-center px-3 font-medium text-[11px] text-muted-foreground uppercase tracking-wider">
                {group.label}
              </span>
              {group.items.map((item) => {
                const isActive = activeNavId === item.id
                const Icon = item.icon
                return (
                  <button
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "group/row relative flex h-8 w-full shrink-0 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-left text-sm",
                      focusRing,
                      isActive
                        ? "font-medium text-sidebar-accent-foreground"
                        : "text-sidebar-foreground hover:text-sidebar-accent-foreground",
                    )}
                    key={item.id}
                    onClick={() => {
                      onNavigate(item.id)
                      onClose?.()
                    }}
                    type="button"
                  >
                    {isActive ? (
                      <motion.span
                        className={cn(activePill, "rounded-lg")}
                        layoutId={`${scopeId}-settings-pill`}
                        transition={SHELL_SPRING}
                      />
                    ) : (
                      <span className="absolute inset-0 rounded-lg transition-colors group-hover/row:bg-sidebar-accent" />
                    )}
                    <Icon className="relative size-4 shrink-0" />
                    <span className="relative min-w-0 flex-1 truncate">{item.label}</span>
                  </button>
                )
              })}
            </nav>
          ))}
        </div>

        <div className="flex items-center gap-2.5 border-sidebar-border border-t p-3">
          <Avatar className="[--avatar-size:--spacing(7)] shrink-0">
            <AvatarFallback className="bg-primary font-semibold text-[11px] text-primary-foreground">
              {user.initials}
            </AvatarFallback>
          </Avatar>
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-medium text-xs leading-tight">{user.name}</span>
            <span className="truncate text-[11px] text-muted-foreground leading-tight">
              {user.email}
            </span>
          </span>
        </div>
      </div>
    </LayoutGroup>
  )
}

function UserMenu({
  user,
  darkMode,
  onToggleDarkMode,
  onSettingsOpen,
  onSignOut,
  menuLinks,
}: {
  user: ShellUser
  darkMode?: boolean
  onToggleDarkMode?: () => void
  onSettingsOpen?: () => void
  onSignOut?: () => void
  menuLinks: ShellMenuLink[]
}): ReactElement {
  return (
    <Menu>
      <RailTip
        hint={<span className="text-muted-foreground">{user.role ?? user.email}</span>}
        label={user.name}
        side="bottom"
      >
        <MenuTrigger
          aria-label={`Account: ${user.name}`}
          className={cn(
            "flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-xl transition-colors hover:bg-sidebar-accent data-popup-open:bg-sidebar-accent",
            focusRing,
          )}
        >
          <Avatar className="[--avatar-size:--spacing(7)]">
            <AvatarFallback className="bg-primary font-semibold text-[11px] text-primary-foreground">
              {user.initials}
            </AvatarFallback>
          </Avatar>
        </MenuTrigger>
      </RailTip>
      <MenuPopup align="end" className="w-56" side="bottom" sideOffset={8}>
        <MenuGroup>
          <MenuGroupLabel>
            <span className="block font-medium text-foreground">{user.name}</span>
            <span className="block font-normal">{user.email}</span>
          </MenuGroupLabel>
          {onSettingsOpen && (
            <MenuItem onClick={onSettingsOpen}>
              <SettingsIcon />
              Workspace settings
            </MenuItem>
          )}
          {onToggleDarkMode && (
            <MenuItem closeOnClick={false} onClick={onToggleDarkMode}>
              {darkMode ? <SunIcon /> : <MoonIcon />}
              {darkMode ? "Light appearance" : "Dark appearance"}
            </MenuItem>
          )}
        </MenuGroup>
        {menuLinks.length > 0 && (
          <>
            <MenuSeparator />
            <MenuGroup>
              {menuLinks.map((link) => {
                const LinkIcon = link.icon
                return (
                  <MenuLinkItem href={link.href} key={link.href} rel="noreferrer" target="_blank">
                    <LinkIcon />
                    {link.label}
                  </MenuLinkItem>
                )
              })}
            </MenuGroup>
          </>
        )}
        <MenuSeparator />
        <MenuItem onClick={onSignOut} variant="destructive">
          <LogOutIcon />
          Sign out
        </MenuItem>
      </MenuPopup>
    </Menu>
  )
}

function TopBar({
  onSearchOpen,
  onMenuOpen,
  actions,
  children,
}: {
  onSearchOpen?: () => void
  onMenuOpen: () => void
  actions: ShellTopAction[]
  children: ReactNode
}): ReactElement {
  const pillId = useId()
  return (
    <LayoutGroup id={pillId}>
      <header
        className="mx-2 mt-2 flex shrink-0 items-center gap-2 rounded-2xl border bg-sidebar-accent px-2 shadow-xs/5 lg:mx-0 lg:mt-0"
        style={{ height: SHELL_LAYOUT.topBarHeight }}
      >
        <Button
          aria-label="Open navigation"
          className="lg:hidden"
          onClick={onMenuOpen}
          size="icon-sm"
          variant="ghost"
        >
          <MenuIcon />
        </Button>
        {onSearchOpen && (
          <Button
            className="h-9 min-w-0 flex-1 shrink justify-start rounded-xl bg-background text-muted-foreground"
            onClick={onSearchOpen}
            variant="outline"
          >
            <SearchIcon />
            <span className="truncate">Search properties, people, enquiries…</span>
            <Kbd className="ms-auto max-sm:hidden">⌘K</Kbd>
          </Button>
        )}
        <div className="ms-auto flex shrink-0 items-center gap-1">
          {actions.map((action) => (
            <RailButton
              count={action.count}
              icon={action.icon}
              key={action.id}
              label={action.label}
              onClick={action.onClick}
              pillId={`${pillId}-top-pill`}
              selected={action.active}
              tipSide="bottom"
            />
          ))}
          {actions.length > 0 && <span className="mx-1 h-5 w-px bg-sidebar-border" />}
          {children}
        </div>
      </header>
    </LayoutGroup>
  )
}

export function AppShell({
  workspaces,
  activeWorkspaceId,
  onWorkspaceChange,
  workspaceMenuLabel = "Branches",
  contentKey,
  primaryNav = [],
  navGroups,
  detailNav,
  activeNavId,
  onNavigate,
  onSettingsOpen,
  onHelpOpen,
  onSignOut,
  menuLinks = [],
  topActions = [],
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
  const [panelTitle, setPanelTitle] = useState<string | null>(null)
  const [desktopPanelHost, setDesktopPanelHost] = useState<HTMLDivElement | null>(null)
  const [mobilePanelHost, setMobilePanelHost] = useState<HTMLDivElement | null>(null)

  const claimPanel = useCallback((title: string) => {
    setPanelTitle(title)
    return () => setPanelTitle((current) => (current === title ? null : current))
  }, [])

  const panelHost = mobileOpen && mobilePanelHost ? mobilePanelHost : desktopPanelHost
  const hasPanel = panelTitle !== null
  const showHeader = breadcrumbs.length > 0 || Boolean(headerActions)

  const renderSidebar = (mobile: boolean): ReactElement => {
    const close = mobile ? () => setMobileOpen(false) : undefined
    const isCollapsed = mobile ? false : collapsed
    return (
      <AnimatePresence initial={false} mode="wait">
        <motion.div
          animate={{ opacity: 1, x: 0 }}
          className="flex h-full min-h-0"
          exit={{ opacity: 0, x: detailNav ? -SHELL_LAYOUT.panelShift : SHELL_LAYOUT.panelShift }}
          initial={{
            opacity: 0,
            x: detailNav ? SHELL_LAYOUT.panelShift : -SHELL_LAYOUT.panelShift,
          }}
          key={detailNav ? `detail-${detailNav.id}` : "spaces"}
          transition={PANEL_TWEEN}
        >
          {detailNav ? (
            <SettingsSidebar
              activeNavId={activeNavId}
              detailNav={detailNav}
              onClose={close}
              onNavigate={onNavigate}
              user={user}
            />
          ) : (
            <SpacesSidebar
              {...sidebarProps}
              collapsed={isCollapsed}
              onClose={close}
              panelHostRef={mobile ? setMobilePanelHost : setDesktopPanelHost}
              part={mobile ? "both" : "rail"}
            />
          )}
        </motion.div>
      </AnimatePresence>
    )
  }

  const sidebarProps: SidebarContentProps = {
    collapsed,
    onExpand: () => setCollapsed(false),
    workspaces,
    activeWorkspaceId,
    onWorkspaceChange,
    workspaceMenuLabel,
    primaryNav,
    navGroups,
    activeNavId,
    onNavigate,
    onSettingsOpen,
    onHelpOpen,
    panelTitle,
    panelHostRef: setDesktopPanelHost,
  }

  return (
    <ShellPanelContext.Provider value={{ host: panelHost, claim: claimPanel }}>
      <MotionConfig reducedMotion="user">
        <TooltipProvider delay={SHELL_LAYOUT.tooltipDelayMs}>
          <div
            className={cn(
              "relative flex h-dvh w-full overflow-hidden bg-sidebar text-foreground",
              className,
            )}
          >
            <aside className="hidden h-full shrink-0 lg:flex">{renderSidebar(false)}</aside>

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
                    className="fixed inset-y-0 left-0 z-50 border-r bg-sidebar shadow-xl lg:hidden"
                    exit={{ x: "-100%" }}
                    initial={{ x: "-100%" }}
                    transition={SHELL_SPRING}
                  >
                    {renderSidebar(true)}
                  </motion.div>
                </>
              )}
            </AnimatePresence>

            <div
              className={cn(
                "flex min-w-0 flex-1 flex-col gap-2 lg:py-2 lg:pe-2",
                !detailNav && "lg:ps-2",
              )}
            >
              {!detailNav && (
                <TopBar
                  actions={topActions}
                  onMenuOpen={() => setMobileOpen(true)}
                  onSearchOpen={onSearchOpen}
                >
                  <UserMenu
                    darkMode={darkMode}
                    menuLinks={menuLinks}
                    onSettingsOpen={onSettingsOpen}
                    onSignOut={onSignOut}
                    onToggleDarkMode={onToggleDarkMode}
                    user={user}
                  />
                </TopBar>
              )}
              <div className="flex min-h-0 flex-1">
                {!detailNav && (
                  <div className="hidden h-full shrink-0 lg:flex">
                    <SpacesSidebar
                      {...sidebarProps}
                      panelHostRef={setDesktopPanelHost}
                      part="panel"
                    />
                  </div>
                )}
                <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background lg:rounded-2xl lg:border lg:shadow-xs/5">
                  {showHeader && (
                    <header className="flex h-13 shrink-0 items-center gap-2 border-b px-3 lg:px-4">
                      {detailNav && (
                        <Button
                          aria-label="Open navigation"
                          className="lg:hidden"
                          onClick={() => setMobileOpen(true)}
                          size="icon-sm"
                          variant="ghost"
                        >
                          <MenuIcon />
                        </Button>
                      )}
                      {!detailNav && hasPanel && (
                        <>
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
                            <TooltipPopup>
                              {collapsed ? "Expand sidebar" : "Collapse sidebar"}
                            </TooltipPopup>
                          </Tooltip>
                          <span className="h-4 w-px bg-border" />
                        </>
                      )}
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
                  )}
                  <div className="min-h-0 flex-1 overflow-y-auto">
                    <motion.div
                      animate={{ opacity: 1, y: 0 }}
                      className="h-full"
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
          </div>
        </TooltipProvider>
      </MotionConfig>
    </ShellPanelContext.Provider>
  )
}

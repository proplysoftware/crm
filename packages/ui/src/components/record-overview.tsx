"use client"

import { ArrowLeftIcon } from "lucide-react"
import { LayoutGroup, motion } from "motion/react"
import { type ReactElement, type ReactNode, useId } from "react"
import { Avatar, AvatarFallback } from "@proply/ui/components/avatar"
import { Button } from "@proply/ui/components/button"
import type { StatusTone } from "@proply/ui/components/status-dot"
import { cn } from "@proply/ui/lib/utils"

const RECORD_MOTION = {
  spring: { type: "spring", stiffness: 420, damping: 36 },
  ease: [0.23, 1, 0.32, 1],
  fillSeconds: 0.6,
  fillDelaySeconds: 0.1,
} as const

const RECORD_RING = {
  radius: 6,
  stroke: 2.5,
  viewBox: 16,
} as const

const PERCENT = 100

const toneSoft: Record<StatusTone, string> = {
  neutral: "bg-muted text-muted-foreground",
  info: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
  success: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  warning: "bg-amber-500/14 text-amber-800 dark:text-amber-300",
  destructive: "bg-red-500/12 text-red-700 dark:text-red-300",
  violet: "bg-violet-500/12 text-violet-700 dark:text-violet-300",
  teal: "bg-teal-500/12 text-teal-700 dark:text-teal-300",
  orange: "bg-orange-500/12 text-orange-700 dark:text-orange-300",
}

const toneSolid: Record<StatusTone, string> = {
  neutral: "bg-muted-foreground/60",
  info: "bg-info",
  success: "bg-success",
  warning: "bg-warning",
  destructive: "bg-destructive",
  violet: "bg-violet-500",
  teal: "bg-teal-500",
  orange: "bg-orange-500",
}

const toneStroke: Record<StatusTone, string> = {
  neutral: "stroke-muted-foreground",
  info: "stroke-info",
  success: "stroke-success",
  warning: "stroke-warning",
  destructive: "stroke-destructive",
  violet: "stroke-violet-500",
  teal: "stroke-teal-500",
  orange: "stroke-orange-500",
}

export interface RecordProperty {
  label: string
  value: ReactNode
}

export interface RecordOverviewTab {
  id: string
  label: string
  count?: number
}

export interface RecordBackAction {
  label: string
  onClick: () => void
}

export interface RecordOverviewProps {
  back?: RecordBackAction
  title: string
  summary?: ReactNode
  badges?: ReactNode
  actions?: ReactNode
  properties: RecordProperty[]
  asideHeader?: ReactNode
  asideFooter?: ReactNode
  tabs: RecordOverviewTab[]
  activeTab: string
  onTabChange: (id: string) => void
  children: ReactNode
  className?: string
}

export function RecordPerson({
  initials,
  tone = "neutral",
  className,
}: {
  initials: string
  tone?: StatusTone
  className?: string
}): ReactElement {
  return (
    <Avatar className={cn("[--avatar-size:--spacing(5)]", className)}>
      <AvatarFallback className={cn("font-medium text-[9px]", toneSoft[tone])}>
        {initials}
      </AvatarFallback>
    </Avatar>
  )
}

export function RecordProgressRing({
  value,
  tone,
}: {
  value: number
  tone: StatusTone
}): ReactElement {
  const center = RECORD_RING.viewBox / 2
  const circumference = 2 * Math.PI * RECORD_RING.radius
  return (
    <svg
      aria-hidden
      className="size-4 -rotate-90"
      viewBox={`0 0 ${RECORD_RING.viewBox} ${RECORD_RING.viewBox}`}
    >
      <circle
        className="stroke-muted"
        cx={center}
        cy={center}
        fill="none"
        r={RECORD_RING.radius}
        strokeWidth={RECORD_RING.stroke}
      />
      <motion.circle
        animate={{ strokeDashoffset: circumference * (1 - value / PERCENT) }}
        className={toneStroke[tone]}
        cx={center}
        cy={center}
        fill="none"
        initial={{ strokeDashoffset: circumference }}
        r={RECORD_RING.radius}
        strokeDasharray={circumference}
        strokeLinecap="round"
        strokeWidth={RECORD_RING.stroke}
        transition={{
          duration: RECORD_MOTION.fillSeconds,
          ease: RECORD_MOTION.ease,
          delay: RECORD_MOTION.fillDelaySeconds,
        }}
      />
    </svg>
  )
}

export function RecordProperties({
  items,
  className,
}: {
  items: RecordProperty[]
  className?: string
}): ReactElement {
  const row = "flex min-h-8 items-center gap-2"
  return (
    <dl className={cn("grid grid-cols-[96px_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm", className)}>
      {items.map((item) => (
        <div className="contents" key={item.label}>
          <dt className={cn(row, "text-muted-foreground text-xs")}>{item.label}</dt>
          <dd className={cn(row, "min-w-0")}>{item.value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function RecordOverview({
  back,
  title,
  summary,
  badges,
  actions,
  properties,
  asideHeader,
  asideFooter,
  tabs,
  activeTab,
  onTabChange,
  children,
  className,
}: RecordOverviewProps): ReactElement {
  const tabGroupId = useId()
  return (
    <div className={cn("@container", className)}>
      <div className="mx-auto flex w-full max-w-5xl gap-10 px-4 py-6 @3xl:px-8 @3xl:py-8">
        <div className="flex min-w-0 flex-1 flex-col gap-6">
          <div className="flex flex-col gap-2">
            {(back || actions) && (
              <div className="flex min-h-8 items-center justify-between gap-3">
                {back ? (
                  <Button className="-ms-2.5" onClick={back.onClick} size="sm" variant="ghost">
                    <ArrowLeftIcon />
                    {back.label}
                  </Button>
                ) : (
                  <span />
                )}
                {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
              </div>
            )}
            <h1 className="mt-2 text-balance font-heading font-semibold text-2xl tracking-tight">
              {title}
            </h1>
            {summary && <p className="max-w-xl text-pretty text-muted-foreground">{summary}</p>}
            {badges && <div className="mt-1 flex flex-wrap items-center gap-1.5">{badges}</div>}
          </div>

          <RecordProperties
            className="rounded-xl border bg-card px-4 py-3 @4xl:hidden"
            items={properties}
          />

          <LayoutGroup id={tabGroupId}>
            <div
              className="flex gap-1 overflow-x-auto border-b [scrollbar-width:none]"
              role="tablist"
            >
              {tabs.map((tab) => {
                const isActive = tab.id === activeTab
                return (
                  <button
                    aria-selected={isActive}
                    className={cn(
                      "relative flex h-9 shrink-0 cursor-pointer items-center gap-1.5 px-2.5 font-medium text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isActive ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                    )}
                    key={tab.id}
                    onClick={() => onTabChange(tab.id)}
                    role="tab"
                    type="button"
                  >
                    {tab.label}
                    {tab.count !== undefined && (
                      <span className="text-muted-foreground text-xs tabular-nums">
                        {tab.count}
                      </span>
                    )}
                    {isActive && (
                      <motion.span
                        className="absolute inset-x-1 -bottom-px h-0.5 rounded-full bg-foreground"
                        layoutId={`${tabGroupId}-tab`}
                        transition={RECORD_MOTION.spring}
                      />
                    )}
                  </button>
                )
              })}
            </div>
          </LayoutGroup>

          <div className="flex flex-col gap-6" role="tabpanel">
            {children}
          </div>
        </div>

        <aside
          aria-label={`${title} details`}
          className="hidden w-64 shrink-0 flex-col gap-4 @4xl:flex"
        >
          {asideHeader}
          <RecordProperties items={properties} />
          {asideFooter && (
            <div className="border-t pt-4 text-muted-foreground text-xs leading-5">
              {asideFooter}
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}

export interface RecordProgressStat {
  label: string
  value: ReactNode
}

export function RecordProgress({
  title,
  value,
  tone,
  meta,
  stats,
}: {
  title: string
  value: number
  tone: StatusTone
  meta?: ReactNode
  stats: RecordProgressStat[]
}): ReactElement {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-medium">{title}</h2>
        {meta && <span className="text-muted-foreground text-xs tabular-nums">{meta}</span>}
      </div>
      <div className="flex items-center gap-3">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
          <motion.div
            animate={{ scaleX: value / PERCENT }}
            className={cn("h-full origin-left rounded-full", toneSolid[tone])}
            initial={{ scaleX: 0 }}
            transition={{
              duration: RECORD_MOTION.fillSeconds,
              ease: RECORD_MOTION.ease,
              delay: RECORD_MOTION.fillDelaySeconds,
            }}
          />
        </div>
        <span className="w-10 text-right font-medium tabular-nums">{value}%</span>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-muted-foreground text-xs tabular-nums">
        {stats.map((stat) => (
          <span key={stat.label}>
            {stat.label} <span className="font-medium text-foreground">{stat.value}</span>
          </span>
        ))}
      </div>
    </section>
  )
}

export interface RecordMilestone {
  id: string
  name: string
  date: string
  done: number
}

export function RecordMilestones({
  title,
  items,
  tone,
  action,
}: {
  title: string
  items: RecordMilestone[]
  tone: StatusTone
  action?: ReactNode
}): ReactElement {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex min-h-7 items-center justify-between">
        <h2 className="font-medium">{title}</h2>
        {action}
      </div>
      <ul className="divide-y rounded-xl border bg-card">
        {items.map((item) => {
          const complete = item.done === PERCENT
          return (
            <li className="flex h-11 items-center gap-3 px-3.5" key={item.id}>
              <span
                aria-label={complete ? "Complete" : `${item.done}% complete`}
                className={cn(
                  "size-2.5 shrink-0 rotate-45 rounded-[calc(var(--radius)*0.2)] border",
                  complete
                    ? "border-success bg-success"
                    : item.done > 0
                      ? cn("border-transparent", toneSolid[tone])
                      : "border-muted-foreground/50",
                )}
                role="img"
              />
              <span
                className={cn(
                  "min-w-0 flex-1 truncate text-sm",
                  complete && "text-muted-foreground",
                )}
              >
                {item.name}
              </span>
              <span className="w-10 text-right text-muted-foreground text-xs tabular-nums">
                {item.done}%
              </span>
              <span className="w-20 text-right text-muted-foreground text-xs tabular-nums">
                {item.date}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export interface RecordActivityEntry {
  id: string
  who: string
  initials: string
  tone?: StatusTone
  text: ReactNode
  detail?: ReactNode
  time: string
}

export function RecordActivity({
  title,
  entries,
  empty,
}: {
  title: string
  entries: RecordActivityEntry[]
  empty?: ReactNode
}): ReactElement {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-medium">{title}</h2>
      {entries.length === 0 ? (
        <p className="text-muted-foreground text-sm">{empty}</p>
      ) : (
        <ul className="relative flex flex-col gap-4 before:absolute before:top-3 before:bottom-3 before:left-[9.5px] before:w-px before:bg-border">
          {entries.map((entry) => (
            <li className="relative flex gap-3" key={entry.id}>
              <RecordPerson
                className="bg-background ring-4 ring-background"
                initials={entry.initials}
                tone={entry.tone}
              />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <p className="text-pretty text-muted-foreground text-sm leading-5">
                  <span className="font-medium text-foreground">{entry.who}</span> {entry.text}
                </p>
                {entry.detail && (
                  <p className="truncate text-muted-foreground text-xs">{entry.detail}</p>
                )}
              </div>
              <span className="shrink-0 text-muted-foreground text-xs tabular-nums leading-5">
                {entry.time}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

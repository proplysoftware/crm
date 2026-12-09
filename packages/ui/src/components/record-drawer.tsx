"use client"

import type React from "react"
import {
  Sheet,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetPanel,
  SheetPopup,
  SheetTitle,
} from "@proply/ui/components/sheet"
import { cn } from "@proply/ui/lib/utils"

export interface RecordDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  subtitle?: string
  leading?: React.ReactNode
  badges?: React.ReactNode
  actions?: React.ReactNode
  footer?: React.ReactNode
  children: React.ReactNode
  className?: string
}

export function RecordDrawer({
  open,
  onOpenChange,
  title,
  subtitle,
  leading,
  badges,
  actions,
  footer,
  children,
  className,
}: RecordDrawerProps): React.ReactElement {
  return (
    <Sheet onOpenChange={onOpenChange} open={open}>
      <SheetPopup className={cn("max-w-lg", className)} side="right" variant="inset">
        <SheetHeader className="border-b pb-4">
          <div className="flex items-start gap-3 pe-8">
            {leading}
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <SheetTitle className="truncate font-heading text-base">{title}</SheetTitle>
              {subtitle && <SheetDescription className="truncate">{subtitle}</SheetDescription>}
              {badges && <div className="mt-1 flex flex-wrap items-center gap-1.5">{badges}</div>}
            </div>
          </div>
          {actions && <div className="mt-3 flex flex-wrap items-center gap-2">{actions}</div>}
        </SheetHeader>
        <SheetPanel className="flex flex-col gap-5 py-5">{children}</SheetPanel>
        {footer && <SheetFooter>{footer}</SheetFooter>}
      </SheetPopup>
    </Sheet>
  )
}

export interface RecordMetaItem {
  label: string
  value: React.ReactNode
}

export function RecordMetaGrid({
  items,
  className,
}: {
  items: RecordMetaItem[]
  className?: string
}): React.ReactElement {
  return (
    <dl
      className={cn("grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border bg-card p-3.5", className)}
    >
      {items.map((item) => (
        <div className="flex min-w-0 flex-col gap-0.5" key={item.label}>
          <dt className="text-muted-foreground text-xs">{item.label}</dt>
          <dd className="truncate font-medium text-sm">{item.value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function RecordSection({
  title,
  action,
  children,
  className,
}: {
  title: string
  action?: React.ReactNode
  children: React.ReactNode
  className?: string
}): React.ReactElement {
  return (
    <section className={cn("flex flex-col gap-2.5", className)}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-medium text-muted-foreground text-xs uppercase tracking-wider">
          {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  )
}

export interface RecordTimelineEntry {
  id: string
  icon?: React.ReactNode
  text: string
  detail?: string
  when: string
}

export function RecordTimeline({
  entries,
  className,
}: {
  entries: RecordTimelineEntry[]
  className?: string
}): React.ReactElement {
  return (
    <ol className={cn("flex flex-col divide-y rounded-xl border bg-card", className)}>
      {entries.map((entry) => (
        <li className="flex items-start gap-2.5 px-3.5 py-2.5" key={entry.id}>
          {entry.icon && (
            <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground [&_svg]:size-3.5">
              {entry.icon}
            </span>
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-foreground text-xs leading-snug">{entry.text}</span>
            {entry.detail && <span className="text-muted-foreground text-xs">{entry.detail}</span>}
          </div>
          <span className="shrink-0 text-muted-foreground text-xs tabular-nums">{entry.when}</span>
        </li>
      ))}
    </ol>
  )
}

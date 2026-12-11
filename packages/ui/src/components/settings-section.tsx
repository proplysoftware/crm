"use client"

import type React from "react"
import { cn } from "@proply/ui/lib/utils"

export interface SettingsSectionProps {
  title: string
  description?: React.ReactNode
  action?: React.ReactNode
  footer?: React.ReactNode
  children?: React.ReactNode
  tone?: "default" | "muted"
  className?: string
}

export function SettingsSection({
  title,
  description,
  action,
  footer,
  children,
  tone = "default",
  className,
}: SettingsSectionProps): React.ReactElement {
  return (
    <section
      className={cn(
        "flex flex-col rounded-xl border",
        tone === "default" ? "bg-card" : "bg-muted/40",
        className,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4 pb-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="font-heading font-semibold text-sm text-foreground">{title}</h2>
          {description && (
            <div className="text-pretty text-muted-foreground text-xs">{description}</div>
          )}
        </div>
        {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
      </div>
      {children && <div className="flex flex-col gap-4 px-4 pb-4">{children}</div>}
      {footer && (
        <div className="flex flex-wrap items-center justify-end gap-2 border-t px-4 py-3">
          {footer}
        </div>
      )}
    </section>
  )
}

export interface SettingsFactProps {
  label: string
  value: React.ReactNode
  className?: string
}

export function SettingsFact({ label, value, className }: SettingsFactProps): React.ReactElement {
  return (
    <div className={cn("flex flex-col gap-0.5 rounded-lg border bg-background p-3", className)}>
      <span className="text-muted-foreground text-xs">{label}</span>
      <span className="font-medium text-sm tabular-nums">{value}</span>
    </div>
  )
}

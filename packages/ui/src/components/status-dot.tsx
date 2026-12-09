"use client"

import type React from "react"
import { cn } from "@proply/ui/lib/utils"

export type StatusTone =
  | "neutral"
  | "info"
  | "success"
  | "warning"
  | "destructive"
  | "violet"
  | "teal"
  | "orange"

const dotToneClasses: Record<StatusTone, { dot: string; text: string }> = {
  neutral: {
    dot: "bg-muted-foreground/60",
    text: "text-muted-foreground",
  },
  info: {
    dot: "bg-info",
    text: "text-info-foreground",
  },
  success: {
    dot: "bg-success",
    text: "text-foreground",
  },
  warning: {
    dot: "bg-warning",
    text: "text-warning-foreground",
  },
  destructive: {
    dot: "bg-destructive",
    text: "text-destructive-foreground",
  },
  violet: {
    dot: "bg-violet-500",
    text: "text-violet-700 dark:text-violet-300",
  },
  teal: {
    dot: "bg-teal-500",
    text: "text-teal-700 dark:text-teal-300",
  },
  orange: {
    dot: "bg-orange-500",
    text: "text-orange-700 dark:text-orange-300",
  },
}

const pillToneClasses: Record<StatusTone, string> = {
  neutral: "bg-muted text-foreground/80",
  info: "bg-sky-500/10 text-sky-700 dark:bg-sky-400/16 dark:text-sky-300",
  success: "bg-emerald-500/12 text-emerald-800 dark:bg-emerald-400/16 dark:text-emerald-300",
  warning: "bg-amber-500/12 text-amber-800 dark:bg-amber-400/16 dark:text-amber-300",
  destructive: "bg-red-500/10 text-red-700 dark:bg-red-400/16 dark:text-red-300",
  violet: "bg-violet-500/10 text-violet-700 dark:bg-violet-400/16 dark:text-violet-300",
  teal: "bg-teal-500/10 text-teal-700 dark:bg-teal-400/16 dark:text-teal-300",
  orange: "bg-orange-500/12 text-orange-800 dark:bg-orange-400/16 dark:text-orange-300",
}

export interface StatusDotProps {
  tone?: StatusTone
  label: string
  className?: string
}

export function StatusDot({
  tone = "neutral",
  label,
  className,
}: StatusDotProps): React.ReactElement {
  const styles = dotToneClasses[tone]
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs", styles.text, className)}>
      <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", styles.dot)} />
      <span className="truncate">{label}</span>
    </span>
  )
}

export interface StatusPillProps {
  tone?: StatusTone
  label: string
  className?: string
  icon?: React.ReactNode
}

export function StatusPill({
  tone = "neutral",
  label,
  className,
  icon,
}: StatusPillProps): React.ReactElement {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 font-medium text-xs",
        pillToneClasses[tone],
        className,
      )}
    >
      {icon}
      {label}
    </span>
  )
}

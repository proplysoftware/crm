"use client"

import { XIcon } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import type React from "react"
import { cn } from "@proply/ui/lib/utils"

const BAR_SPRING = { type: "spring", stiffness: 520, damping: 42, mass: 0.9 } as const

export interface FloatingActionBarProps {
  selectedCount: number
  onClear: () => void
  children: React.ReactNode
  className?: string
}

export function FloatingActionBar({
  selectedCount,
  onClear,
  children,
  className,
}: FloatingActionBarProps): React.ReactElement {
  return (
    <AnimatePresence>
      {selectedCount > 0 && (
        <motion.div
          animate={{ opacity: 1, y: 0, scale: 1 }}
          className={cn(
            "pointer-events-auto fixed bottom-5 left-1/2 z-40 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-1 rounded-full bg-primary px-2 py-1.5 text-primary-foreground text-sm shadow-lg/15 dark:border dark:bg-popover dark:text-popover-foreground dark:shadow-lg/40",
            className,
          )}
          exit={{ opacity: 0, y: 12, scale: 0.96 }}
          initial={{ opacity: 0, y: 16, scale: 0.96 }}
          role="region"
          aria-label="Bulk actions"
          transition={BAR_SPRING}
        >
          <span className="px-2.5 font-medium text-xs tabular-nums">{selectedCount} selected</span>
          <FloatingActionBarDivider />
          <div className="flex items-center gap-0.5 overflow-x-auto">{children}</div>
          <FloatingActionBarDivider />
          <button
            aria-label="Clear selection"
            className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full outline-none transition-colors hover:bg-primary-foreground/12 focus-visible:ring-2 focus-visible:ring-primary-foreground/40 dark:hover:bg-accent dark:focus-visible:ring-ring"
            onClick={onClear}
            type="button"
          >
            <XIcon className="size-3.5" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

export function FloatingActionBarDivider(): React.ReactElement {
  return (
    <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-primary-foreground/20 dark:bg-border" />
  )
}

export function FloatingActionBarButton({
  className,
  destructive = false,
  ...props
}: React.ComponentProps<"button"> & { destructive?: boolean }): React.ReactElement {
  return (
    <button
      className={cn(
        "flex h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 font-medium text-xs outline-none transition-[color,background-color,scale] duration-150 ease-out active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-primary-foreground/40 dark:focus-visible:ring-ring [&_svg]:size-3.5",
        destructive
          ? "text-red-300 hover:bg-red-500/20 dark:text-destructive-foreground dark:hover:bg-destructive/15"
          : "hover:bg-primary-foreground/12 dark:hover:bg-accent",
        className,
      )}
      type="button"
      {...props}
    />
  )
}

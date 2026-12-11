"use client"

import { ArrowDownIcon, ArrowUpIcon } from "lucide-react"
import type React from "react"
import { Button } from "@proply/ui/components/button"
import { Switch } from "@proply/ui/components/switch"
import { cn } from "@proply/ui/lib/utils"

export interface BlockOrderItem {
  id: string
  label: string
  description?: string
  enabled: boolean
}

export interface BlockOrderEditorProps {
  items: ReadonlyArray<BlockOrderItem>
  onMove: (id: string, direction: -1 | 1) => void
  onToggle: (id: string, enabled: boolean) => void
  disabled?: boolean
  className?: string
}

export function BlockOrderEditor({
  items,
  onMove,
  onToggle,
  disabled = false,
  className,
}: BlockOrderEditorProps): React.ReactElement {
  return (
    <ol className={cn("divide-y rounded-xl border bg-card", className)}>
      {items.map((item, index) => (
        <li className="flex items-center gap-3 px-3 py-2.5" key={item.id}>
          <span className="w-5 shrink-0 text-center text-muted-foreground text-xs tabular-nums">
            {index + 1}
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className={cn("text-sm", !item.enabled && "text-muted-foreground line-through")}>
              {item.label}
            </span>
            {item.description && (
              <span className="text-muted-foreground text-xs">{item.description}</span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              aria-label={`Move ${item.label} up`}
              disabled={disabled || index === 0}
              onClick={() => onMove(item.id, -1)}
              size="icon-sm"
              variant="ghost"
            >
              <ArrowUpIcon />
            </Button>
            <Button
              aria-label={`Move ${item.label} down`}
              disabled={disabled || index === items.length - 1}
              onClick={() => onMove(item.id, 1)}
              size="icon-sm"
              variant="ghost"
            >
              <ArrowDownIcon />
            </Button>
            <Switch
              aria-label={`Show ${item.label}`}
              checked={item.enabled}
              disabled={disabled}
              onCheckedChange={(checked) => onToggle(item.id, checked)}
            />
          </div>
        </li>
      ))}
    </ol>
  )
}

"use client"

import { PlusIcon, XIcon } from "lucide-react"
import type React from "react"
import { useState } from "react"
import { Button } from "@proply/ui/components/button"
import { Input } from "@proply/ui/components/input"
import { cn } from "@proply/ui/lib/utils"

export interface AppraisalListEditorProps {
  items: ReadonlyArray<string>
  onItemsChange: (items: string[]) => void
  placeholder?: string
  addLabel?: string
  emptyLabel?: string
  maxLength?: number
  className?: string
  "aria-label"?: string
}

export function AppraisalListEditor({
  items,
  onItemsChange,
  placeholder,
  addLabel = "Add",
  emptyLabel,
  maxLength,
  className,
  "aria-label": ariaLabel,
}: AppraisalListEditorProps): React.ReactElement {
  const [text, setText] = useState("")
  const add = () => {
    const value = text.trim()
    if (value.length === 0) return
    onItemsChange([...items, value])
    setText("")
  }
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      {items.length > 0 ? (
        <ul className="flex flex-col divide-y rounded-lg border bg-card">
          {items.map((item, index) => (
            <li className="flex min-h-10 items-center gap-2 px-3 text-sm" key={`${index}-${item}`}>
              <span className="min-w-0 flex-1 text-pretty">{item}</span>
              <Button
                aria-label={`Remove ${item}`}
                onClick={() => onItemsChange(items.filter((_, position) => position !== index))}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <XIcon />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        emptyLabel && <p className="text-muted-foreground text-xs">{emptyLabel}</p>
      )}
      <div className="flex items-center gap-2">
        <Input
          aria-label={ariaLabel ?? placeholder}
          maxLength={maxLength}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault()
              add()
            }
          }}
          placeholder={placeholder}
          value={text}
        />
        <Button disabled={text.trim().length === 0} onClick={add} type="button" variant="outline">
          <PlusIcon />
          {addLabel}
        </Button>
      </div>
    </div>
  )
}

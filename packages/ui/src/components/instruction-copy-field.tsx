"use client"

import { CheckIcon, CopyIcon } from "lucide-react"
import type React from "react"
import { useEffect, useState } from "react"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@proply/ui/components/input-group"
import { Button } from "@proply/ui/components/button"
import { cn } from "@proply/ui/lib/utils"

const COPIED_FEEDBACK_MS = 2_000

export interface CopyFieldProps {
  value: string
  label: string
  onCopied?: () => void
  onCopyFailed?: () => void
  className?: string
}

export function CopyField({
  value,
  label,
  onCopied,
  onCopyFailed,
  className,
}: CopyFieldProps): React.ReactElement {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return undefined
    const timer = setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS)
    return () => clearTimeout(timer)
  }, [copied])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      onCopied?.()
    } catch {
      onCopyFailed?.()
    }
  }

  return (
    <InputGroup className={cn("w-full", className)}>
      <InputGroupInput
        aria-label={label}
        className="font-mono text-xs"
        onFocus={(event) => event.currentTarget.select()}
        readOnly
        size="sm"
        value={value}
      />
      <InputGroupAddon align="inline-end">
        <Button
          aria-label={copied ? "Copied" : `Copy ${label}`}
          onClick={() => void copy()}
          size="icon-xs"
          variant="ghost"
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
        </Button>
      </InputGroupAddon>
    </InputGroup>
  )
}

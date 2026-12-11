"use client"

import { CircleAlertIcon, InfoIcon, TriangleAlertIcon } from "lucide-react"
import type React from "react"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@proply/ui/components/alert"
import { Button } from "@proply/ui/components/button"

export interface ErrorAlertProps {
  title: string
  message?: string
  items?: ReadonlyArray<string>
  variant?: "error" | "warning" | "default"
  onRetry?: () => void
  retryLabel?: string
  className?: string
}

const ICONS = {
  error: CircleAlertIcon,
  warning: TriangleAlertIcon,
  default: InfoIcon,
} as const

export function ErrorAlert({
  title,
  message,
  items,
  variant = "error",
  onRetry,
  retryLabel = "Try again",
  className,
}: ErrorAlertProps): React.ReactElement {
  const Icon = ICONS[variant]
  return (
    <Alert className={className} variant={variant}>
      <Icon />
      <AlertTitle>{title}</AlertTitle>
      {(message || (items && items.length > 0)) && (
        <AlertDescription>
          {message && <p>{message}</p>}
          {items && items.length > 0 && (
            <ul className="flex list-disc flex-col gap-1 ps-4">
              {items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
        </AlertDescription>
      )}
      {onRetry && (
        <AlertAction>
          <Button onClick={onRetry} size="xs" variant="outline">
            {retryLabel}
          </Button>
        </AlertAction>
      )}
    </Alert>
  )
}

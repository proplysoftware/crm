"use client"

import type React from "react"
import type { FormEvent } from "react"
import { Button } from "@proply/ui/components/button"
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "@proply/ui/components/dialog"
import { ErrorAlert } from "@proply/ui/components/instruction-error-alert"

export interface ActionDialogError {
  title: string
  message?: string
  items?: ReadonlyArray<string>
}

export interface ActionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: React.ReactNode
  submitLabel: string
  onSubmit: () => void
  pending?: boolean
  submitDisabled?: boolean
  destructive?: boolean
  error?: ActionDialogError | null
  children?: React.ReactNode
  className?: string
}

export function ActionDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  onSubmit,
  pending = false,
  submitDisabled = false,
  destructive = false,
  error,
  children,
  className,
}: ActionDialogProps): React.ReactElement {
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (pending || submitDisabled) return
    onSubmit()
  }
  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogPopup className={className}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form noValidate onSubmit={submit}>
          <DialogPanel className="flex flex-col gap-4">
            {children}
            {error && (
              <ErrorAlert items={error.items} message={error.message} title={error.title} />
            )}
          </DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
            <Button
              disabled={submitDisabled}
              loading={pending}
              type="submit"
              variant={destructive ? "destructive" : "default"}
            >
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  )
}

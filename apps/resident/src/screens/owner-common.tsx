import { useNavigate } from "@tanstack/react-router"
import { LinkIcon, RefreshCwIcon } from "lucide-react"
import { useEffect, useRef } from "react"
import type React from "react"

import type { PackBlockKey } from "@proply/contracts/appraisal"
import { Button } from "@proply/ui/components/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@proply/ui/components/empty"
import { OwnerContact } from "@proply/ui/components/owner-page"
import { Skeleton } from "@proply/ui/components/skeleton"

import type { OwnerFailure } from "../lib/owner-api"
import { OWNER_TRACKING } from "../lib/owner-config"

export function OwnerPrivacyMeta(): React.ReactElement {
  return (
    <>
      <meta content="noindex, nofollow" name="robots" />
      <meta content="no-referrer" name="referrer" />
    </>
  )
}

export function useDocumentTitle(title: string): void {
  useEffect(() => {
    const previous = document.title
    document.title = title
    return () => {
      document.title = previous
    }
  }, [title])
}

export function OwnerLoading(): React.ReactElement {
  return (
    <div aria-busy="true" className="min-h-svh bg-muted/40">
      <div className="border-b bg-background">
        <div className="mx-auto max-w-3xl px-4 py-3 sm:px-6">
          <Skeleton className="h-8 w-32" />
        </div>
      </div>
      <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-6 sm:gap-6 sm:px-6 sm:py-10">
        <p className="sr-only" role="status">
          Loading
        </p>
        <Skeleton className="h-48 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
        <Skeleton className="h-40 rounded-2xl" />
      </div>
    </div>
  )
}

type OwnerLinkKind = "pack" | "proposal"

export interface OwnerFailureViewProps {
  failure: OwnerFailure
  linkKind: OwnerLinkKind
  onRetry: () => void
}

const INACTIVE_TITLE: Record<OwnerLinkKind, string> = {
  pack: "This page is no longer available",
  proposal: "This proposal is no longer available",
}

export function OwnerFailureView({
  failure,
  linkKind,
  onRetry,
}: OwnerFailureViewProps): React.ReactElement {
  const title =
    failure.state === "inactive"
      ? INACTIVE_TITLE[linkKind]
      : failure.state === "not_found"
        ? "We can't find this page"
        : "We couldn't load this page"
  const description =
    failure.state === "inactive"
      ? "Please contact us and we'll help."
      : failure.state === "not_found"
        ? "Check the link in your message, or contact the agent who sent it."
        : failure.state === "precondition"
          ? failure.message
          : "Please check your connection and try again."
  return (
    <main className="flex min-h-svh items-center justify-center bg-muted/40 px-4">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <LinkIcon aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>
            <h1>{title}</h1>
          </EmptyTitle>
          <EmptyDescription>{description}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          {failure.state === "inactive" ? (
            <OwnerContact
              className="items-center"
              email={failure.branchEmail}
              phone={failure.branchPhone}
            />
          ) : null}
          {failure.state === "unavailable" ? (
            <Button onClick={onRetry} variant="outline">
              <RefreshCwIcon aria-hidden="true" />
              Try again
            </Button>
          ) : null}
        </EmptyContent>
      </Empty>
    </main>
  )
}

export interface InactiveRedirectProps {
  to: "/pack/$token" | "/proposal/$token"
  token: string
}

export function InactiveRedirect({ to, token }: InactiveRedirectProps): React.ReactElement {
  const navigate = useNavigate()
  useEffect(() => {
    void navigate({ to, params: { token }, replace: true })
  }, [navigate, to, token])
  return <OwnerLoading />
}

export interface TrackedBlockProps {
  blockKey: PackBlockKey
  onView: (blockKey: PackBlockKey) => void
  children: React.ReactNode
}

function thresholdSteps(): ReadonlyArray<number> {
  return Array.from(
    { length: OWNER_TRACKING.thresholdSteps + 1 },
    (_, step) => step / OWNER_TRACKING.thresholdSteps,
  )
}

function isMeaningfullyVisible(entry: IntersectionObserverEntry): boolean {
  if (!entry.isIntersecting) return false
  if (entry.intersectionRatio >= OWNER_TRACKING.visibleShare) return true
  return (
    entry.rootBounds !== null &&
    entry.intersectionRect.height >= entry.rootBounds.height * OWNER_TRACKING.visibleShare
  )
}

export function TrackedBlock({
  blockKey,
  onView,
  children,
}: TrackedBlockProps): React.ReactElement {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = ref.current
    if (node === null || typeof IntersectionObserver === "undefined") return
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some(isMeaningfullyVisible)) return
        observer.disconnect()
        onView(blockKey)
      },
      { threshold: [...thresholdSteps()] },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [blockKey, onView])
  return (
    <div data-block={blockKey} ref={ref}>
      {children}
    </div>
  )
}

export interface AttributionListProps {
  items: ReadonlyArray<string>
}

export function AttributionList({ items }: AttributionListProps): React.ReactElement | null {
  if (items.length === 0) return null
  return (
    <div className="flex flex-col gap-1 text-muted-foreground text-xs">
      <p className="font-medium">Sources</p>
      <ul className="flex flex-col gap-1">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  )
}

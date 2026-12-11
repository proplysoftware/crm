"use client"

import type React from "react"
import { Avatar, AvatarFallback, AvatarImage } from "@proply/ui/components/avatar"
import { cn } from "@proply/ui/lib/utils"

export function OwnerStatGrid({
  className,
  ...props
}: React.ComponentProps<"dl">): React.ReactElement {
  return (
    <dl
      className={cn("grid grid-cols-1 gap-3 sm:grid-cols-2", className)}
      data-slot="owner-stat-grid"
      {...props}
    />
  )
}

export interface OwnerStatProps extends Omit<React.ComponentProps<"div">, "title"> {
  label: React.ReactNode
  value: React.ReactNode
  period?: React.ReactNode
  source?: React.ReactNode
  note?: React.ReactNode
}

export function OwnerStat({
  label,
  value,
  period,
  source,
  note,
  className,
  ...props
}: OwnerStatProps): React.ReactElement {
  return (
    <div
      className={cn(
        "flex flex-col gap-1 rounded-xl border bg-background p-4 print:break-inside-avoid",
        className,
      )}
      data-slot="owner-stat"
      {...props}
    >
      <dt className="text-muted-foreground text-sm">{label}</dt>
      <dd className="font-heading font-semibold text-2xl tabular-nums">{value}</dd>
      {period ? <dd className="text-muted-foreground text-xs">{period}</dd> : null}
      {note ? <dd className="text-muted-foreground text-xs">{note}</dd> : null}
      {source ? <dd className="text-muted-foreground text-xs">{source}</dd> : null}
    </div>
  )
}

export interface OwnerFigureProps extends Omit<React.ComponentProps<"div">, "title"> {
  label: React.ReactNode
  value: React.ReactNode
  qualifier?: React.ReactNode
  range?: React.ReactNode
}

export function OwnerFigure({
  label,
  value,
  qualifier,
  range,
  className,
  children,
  ...props
}: OwnerFigureProps): React.ReactElement {
  return (
    <div
      className={cn(
        "flex flex-col gap-2 rounded-xl border bg-background p-5 print:break-inside-avoid",
        className,
      )}
      data-slot="owner-figure"
      {...props}
    >
      <p className="text-muted-foreground text-sm">{label}</p>
      <p className="flex flex-col gap-0.5">
        {qualifier ? <span className="font-medium text-sm">{qualifier}</span> : null}
        <span className="font-heading font-semibold text-3xl tabular-nums sm:text-4xl">
          {value}
        </span>
      </p>
      {range ? <p className="text-sm tabular-nums">{range}</p> : null}
      {children}
    </div>
  )
}

export function OwnerFactList({
  className,
  ...props
}: React.ComponentProps<"dl">): React.ReactElement {
  return (
    <dl
      className={cn("flex flex-col divide-y", className)}
      data-slot="owner-fact-list"
      {...props}
    />
  )
}

export interface OwnerFactProps extends Omit<React.ComponentProps<"div">, "title"> {
  label: React.ReactNode
  value: React.ReactNode
  detail?: React.ReactNode
  action?: React.ReactNode
}

export function OwnerFact({
  label,
  value,
  detail,
  action,
  className,
  ...props
}: OwnerFactProps): React.ReactElement {
  return (
    <div
      className={cn(
        "grid grid-cols-1 gap-1 py-3 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-4 print:break-inside-avoid",
        className,
      )}
      data-slot="owner-fact"
      {...props}
    >
      <dt className="text-muted-foreground text-sm">{label}</dt>
      <dd className="flex min-w-0 flex-col items-start gap-1">
        <div className="font-medium text-sm">{value}</div>
        {detail ? (
          <div className="flex flex-col gap-0.5 text-muted-foreground text-xs">{detail}</div>
        ) : null}
        {action ? <div className="print:hidden">{action}</div> : null}
      </dd>
    </div>
  )
}

export interface OwnerPersonProps extends React.ComponentProps<"div"> {
  name: string
  photoUrl?: string | null
  subtitle?: React.ReactNode
  size?: "default" | "lg"
}

function initialsOf(name: string): string {
  return name
    .split(/\s+/u)
    .filter((part) => part.length > 0)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("")
}

export function OwnerPerson({
  name,
  photoUrl,
  subtitle,
  size = "default",
  className,
  children,
  ...props
}: OwnerPersonProps): React.ReactElement {
  return (
    <div className={cn("flex items-start gap-3", className)} data-slot="owner-person" {...props}>
      <Avatar
        className={cn(
          "border bg-muted",
          size === "lg" ? "[--avatar-size:--spacing(16)]" : "[--avatar-size:--spacing(10)]",
        )}
      >
        {photoUrl ? <AvatarImage alt="" referrerPolicy="no-referrer" src={photoUrl} /> : null}
        <AvatarFallback aria-hidden="true">{initialsOf(name)}</AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="font-medium text-base">{name}</p>
        {subtitle ? <p className="text-muted-foreground text-sm">{subtitle}</p> : null}
        {children}
      </div>
    </div>
  )
}

export interface OwnerQuoteProps extends React.ComponentProps<"figure"> {
  text: string
  attribution: React.ReactNode
  detail?: React.ReactNode
}

export function OwnerQuote({
  text,
  attribution,
  detail,
  className,
  ...props
}: OwnerQuoteProps): React.ReactElement {
  return (
    <figure
      className={cn("flex flex-col gap-2 border-s-2 ps-4 print:break-inside-avoid", className)}
      data-slot="owner-quote"
      {...props}
    >
      <blockquote className="whitespace-pre-line text-pretty text-sm/6">{text}</blockquote>
      <figcaption className="flex flex-wrap gap-x-3 gap-y-0.5 text-muted-foreground text-xs">
        <span className="font-medium text-foreground">{attribution}</span>
        {detail ? <span>{detail}</span> : null}
      </figcaption>
    </figure>
  )
}

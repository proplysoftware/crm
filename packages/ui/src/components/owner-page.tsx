"use client"

import { MailIcon, PhoneIcon } from "lucide-react"
import { useId } from "react"
import type React from "react"
import { cn } from "@proply/ui/lib/utils"

export interface OwnerPageProps extends React.ComponentProps<"div"> {
  brandName: string
  brandLogoUrl?: string | null
  headerAction?: React.ReactNode
  footer?: React.ReactNode
}

export function OwnerPage({
  brandName,
  brandLogoUrl,
  headerAction,
  footer,
  className,
  children,
  ...props
}: OwnerPageProps): React.ReactElement {
  const mainId = useId()
  return (
    <div
      className={cn("min-h-svh bg-muted/40 print:bg-transparent", className)}
      data-slot="owner-page"
      {...props}
    >
      <a
        className="sr-only rounded-md bg-background px-3 py-2 font-medium text-sm focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:z-50 focus:ring-2 focus:ring-ring"
        href={`#${mainId}`}
      >
        Skip to content
      </a>
      <header className="border-b bg-background print:border-b-2">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-3 sm:px-6 print:max-w-none print:px-0">
          {brandLogoUrl ? (
            <img
              alt={brandName}
              className="h-8 w-auto max-w-48 object-contain sm:h-9"
              referrerPolicy="no-referrer"
              src={brandLogoUrl}
            />
          ) : (
            <span className="font-heading font-semibold text-base">{brandName}</span>
          )}
          {headerAction ? <div className="print:hidden">{headerAction}</div> : null}
        </div>
      </header>
      <main
        className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-6 outline-none sm:gap-6 sm:px-6 sm:py-10 print:max-w-none print:gap-8 print:px-0"
        id={mainId}
        tabIndex={-1}
      >
        {children}
      </main>
      {footer ? (
        <footer className="mx-auto max-w-3xl px-4 pb-10 text-muted-foreground text-sm sm:px-6 print:max-w-none print:px-0">
          {footer}
        </footer>
      ) : null}
    </div>
  )
}

export interface OwnerSectionProps extends Omit<React.ComponentProps<"section">, "title"> {
  title: React.ReactNode
  eyebrow?: React.ReactNode
  description?: React.ReactNode
  headingLevel?: 1 | 2
}

export function OwnerSection({
  title,
  eyebrow,
  description,
  headingLevel = 2,
  className,
  children,
  ...props
}: OwnerSectionProps): React.ReactElement {
  const headingId = useId()
  const Heading = headingLevel === 1 ? "h1" : "h2"
  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        "flex scroll-mt-6 flex-col gap-5 rounded-2xl border bg-card p-5 text-card-foreground shadow-xs/5 sm:gap-6 sm:p-8 print:rounded-none print:border-0 print:border-t print:bg-transparent print:p-0 print:pt-6 print:shadow-none",
        className,
      )}
      data-slot="owner-section"
      {...props}
    >
      <div className="flex flex-col gap-1.5">
        {eyebrow ? (
          <p className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
            {eyebrow}
          </p>
        ) : null}
        <Heading
          className={cn(
            "text-balance font-heading font-semibold",
            headingLevel === 1 ? "text-2xl sm:text-3xl" : "text-xl sm:text-2xl",
          )}
          id={headingId}
        >
          {title}
        </Heading>
        {description ? <p className="text-muted-foreground text-sm">{description}</p> : null}
      </div>
      {children}
    </section>
  )
}

export interface OwnerSubsectionProps extends Omit<React.ComponentProps<"div">, "title"> {
  title: React.ReactNode
}

export function OwnerSubsection({
  title,
  className,
  children,
  ...props
}: OwnerSubsectionProps): React.ReactElement {
  const headingId = useId()
  return (
    <div
      aria-labelledby={headingId}
      className={cn("flex flex-col gap-3", className)}
      data-slot="owner-subsection"
      role="group"
      {...props}
    >
      <h3 className="font-heading font-semibold text-base" id={headingId}>
        {title}
      </h3>
      {children}
    </div>
  )
}

export interface OwnerProseProps extends React.ComponentProps<"div"> {
  text: string
}

export function OwnerProse({ text, className, ...props }: OwnerProseProps): React.ReactElement {
  const paragraphs = text
    .split(/\n\s*\n/u)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0)
  return (
    <div
      className={cn("flex flex-col gap-3 text-pretty text-base/7 sm:text-sm/6", className)}
      data-slot="owner-prose"
      {...props}
    >
      {paragraphs.map((paragraph, index) => (
        <p className="whitespace-pre-line" key={index}>
          {paragraph}
        </p>
      ))}
    </div>
  )
}

export interface OwnerContactProps extends React.ComponentProps<"ul"> {
  phone: string | null
  email: string | null
}

export function OwnerContact({
  phone,
  email,
  className,
  ...props
}: OwnerContactProps): React.ReactElement | null {
  if (phone === null && email === null) return null
  return (
    <ul className={cn("flex flex-col gap-2", className)} data-slot="owner-contact" {...props}>
      {phone !== null ? (
        <li>
          <a
            className="inline-flex min-h-11 items-center gap-2 font-medium text-foreground underline-offset-4 hover:underline sm:min-h-0"
            href={`tel:${phone.replace(/\s+/gu, "")}`}
          >
            <PhoneIcon aria-hidden="true" className="size-4 text-muted-foreground" />
            {phone}
          </a>
        </li>
      ) : null}
      {email !== null ? (
        <li>
          <a
            className="inline-flex min-h-11 items-center gap-2 break-all font-medium text-foreground underline-offset-4 hover:underline sm:min-h-0"
            href={`mailto:${email}`}
          >
            <MailIcon aria-hidden="true" className="size-4 text-muted-foreground" />
            {email}
          </a>
        </li>
      ) : null}
    </ul>
  )
}

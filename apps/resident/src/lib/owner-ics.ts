import { OWNER_CALENDAR } from "./owner-config"

export interface CalendarInvite {
  readonly uid: string
  readonly stampAt: string
  readonly startAt: string
  readonly endAt: string
  readonly summary: string
  readonly location: string
  readonly description: string
}

const encoder = new TextEncoder()

function icsTimestamp(isoDateTime: string): string {
  return new Date(isoDateTime)
    .toISOString()
    .replace(/\.\d{3}Z$/u, "Z")
    .replace(/[-:]/gu, "")
}

function escapeText(value: string): string {
  return value
    .replace(/\\/gu, "\\\\")
    .replace(/\r?\n/gu, "\\n")
    .replace(/,/gu, "\\,")
    .replace(/;/gu, "\\;")
}

function foldLine(line: string): string {
  const parts: Array<string> = []
  let current = ""
  let size = 0
  for (const char of line) {
    const bytes = encoder.encode(char).length
    const limit =
      parts.length === 0 ? OWNER_CALENDAR.lineOctetLimit : OWNER_CALENDAR.lineOctetLimit - 1
    if (size + bytes > limit) {
      parts.push(current)
      current = ""
      size = 0
    }
    current += char
    size += bytes
  }
  parts.push(current)
  return parts.join("\r\n ")
}

function buildCalendarFile(invite: CalendarInvite): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:${OWNER_CALENDAR.productId}`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${invite.uid}@${OWNER_CALENDAR.uidDomain}`,
    `DTSTAMP:${icsTimestamp(invite.stampAt)}`,
    `DTSTART:${icsTimestamp(invite.startAt)}`,
    `DTEND:${icsTimestamp(invite.endAt)}`,
    `SUMMARY:${escapeText(invite.summary)}`,
    `LOCATION:${escapeText(invite.location)}`,
    `DESCRIPTION:${escapeText(invite.description)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ]
  return `${lines.map(foldLine).join("\r\n")}\r\n`
}

export function calendarDataUrl(invite: CalendarInvite): string {
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(buildCalendarFile(invite))}`
}

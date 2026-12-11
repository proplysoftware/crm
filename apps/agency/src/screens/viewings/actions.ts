import { Schema } from "effect"
import * as V from "@proply/contracts/viewing"
import { rpc } from "../../lib/rpc"
import { DISPLAY, TIME } from "../instructions/shared/config"
import { describeError } from "../instructions/shared/errors"
import { penceToPoundsInput } from "../instructions/shared/format"

export const deskQuery = (filters: typeof V.DeskFilters.Type) => ({
  queryKey: ["viewing", "desk", filters],
  queryFn: () => rpc.agency((c) => c.ViewingDesk(filters)),
  retry: false,
})

export const titles = {
  enquiry: "Log enquiry",
  book: "Book viewing",
  add: "Add applicant",
  next: "Book follow-on",
  defaults: "Set access defaults",
  register: "Register keys",
  lockbox: "Manage lockbox code",
  reveal: "Reveal lockbox code",
  access: "Change access",
  promote: "Promote booking",
  move: "Reschedule visit",
  cancel: "Cancel viewing",
  follow: "Set follow-up",
  correct: "Reopen attendance",
  agent: "Confirm agent",
  applicant: "Confirm applicant",
  owner: "Confirm owner",
  tenant: "Record tenant consent",
  notice: "Record written notice",
  refuse: "Record refusal",
  alternative: "Request another time",
  attend: "Mark attended",
  missed: "Record no-show",
  feedback: "Record feedback",
  share: "Share with owner",
  offer: "Create offer",
  link: "Manage links",
  checkout: "Check out keys",
  checkin: "Return keys",
  lost: "Report lost keys",
} as const
export type Action = keyof typeof titles
export interface Command {
  action: Action
  lead?: V.Lead
  listing: V.ListingChoice
  viewing?: V.Viewing
}
export const label = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replaceAll("_", " ")
export const options = (values: readonly string[]) =>
  values.map((value) => ({ value, label: label(value) }))
export class InvalidForm extends Error {}
export const failure = (err: unknown) => {
  if (err instanceof InvalidForm) return { title: "Check your entries", message: err.message }
  if (Schema.is(V.ViewingError)(err))
    return { title: label(err.code.toLowerCase()), message: err.message, items: err.details }
  return describeError(err)
}
const clock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: DISPLAY.timeZone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
})
const localTime = (date: number) => clock.format(date).replace(" ", "T")
export function instant(local: string) {
  const utc = Date.parse(local + "Z")
  if (!Number.isFinite(utc)) throw new InvalidForm("Enter a date and time for the visit.")
  const matches = [utc, utc - TIME.hourMs].filter((ms) => localTime(ms) === local)
  const value = matches[0]
  if (value === undefined || matches.length !== 1)
    throw new InvalidForm("Choose an unambiguous UK time outside the clock change.")
  return new Date(value).toISOString()
}
export function exactPence(value: string) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value.trim()))
    throw new InvalidForm("Enter a price in pounds with up to two decimal places.")
  const [units, fraction = ""] = value.trim().split(".")
  return BigInt(units + fraction.padEnd(2, "0")).toString()
}
const checked = <S extends Schema.Decoder<unknown>>(schema: S, value: unknown): S["Type"] => {
  const result = Schema.decodeUnknownOption(schema)(value)
  if ("value" in result) return result.value
  throw new InvalidForm("Check required fields, dates and amounts before saving.")
}
export function initialValues({ listing, viewing: v, action }: Command) {
  const a = v?.access ?? listing.access,
    feedback = v?.feedback
  const group = action === "move" || (action === "add" && v?.viewingMode === "open_house")
  const step = V.VIEWING_LIMITS.durationMinutes * TIME.minuteMs
  const start =
    group && v
      ? Date.parse(v.siteStartAt)
      : action === "add" && v
        ? Date.parse(v.endAt)
        : Math.ceil((Date.now() + TIME.hourMs) / step) * step
  const end = group && v ? Date.parse(v.siteEndAt) : start + step
  const qualification = v?.qualification?.kind === "renting" ? v.qualification : null
  const role =
    v?.status === "attended" ? (v.sharedWithOwnerAt ? "report" : "feedback") : "applicant"
  return {
    name: "",
    phone: "",
    email: "",
    source: action === "enquiry" ? "enquiry" : "direct",
    enquiryId: "",
    assigned: "",
    mode: "individual",
    capacity: "",
    start: localTime(start),
    end: localTime(end),
    siteEnd: localTime(end + TIME.hourMs),
    occupant: String(a.occupantType),
    method: String(a.accessMethod),
    arrangements: String(a.viewingArrangements),
    key: a.keySetId ?? "",
    instruction: a.viewingInstructions ?? "",
    hours: String(a.occupantNoticeRequiredHours),
    days: String(v?.followUpDays ?? V.VIEWING_LIMITS.followUpDays),
    override: "",
    explanation: "",
    reason: "",
    partyId: v?.affectedOccupierPartyIds[0] ?? "",
    role,
    recipient: "",
    channel: "",
    scope: "single_slot",
    by: "office",
    tag: "",
    lockbox: "",
    expected: v ? localTime(Date.parse(v.siteEndAt) + TIME.hourMs) : "",
    outcome: v?.outcome ?? "awaiting_follow_up",
    privateNotes: feedback?.internalNotes ?? "",
    summary: feedback?.vendorSafeSummary ?? "",
    amount: penceToPoundsInput(listing.pricePence),
    funding: "",
    currency: String(DISPLAY.currency),
    conditions: "",
    completion: "",
    moveIn: qualification?.desiredMoveInDate ?? "",
    term: qualification?.termMonths?.toString() ?? "",
    room: "",
    budget: "",
    position: "",
    finance: "",
    chain: "",
    adults: "",
    children: "",
    income: "",
  }
}
export type Values = ReturnType<typeof initialValues>
export const initialFlags = ({ viewing: v, action }: Command) => ({
  follow: action === "follow" ? (v?.followUpEnabled ?? true) : true,
  notifyApplicant: true,
  notifyOwner: true,
  overlap: false,
  provisional: false,
  backdated: false,
  keep: false,
  revoke: false,
  removeCode: false,
  marketing: false,
  qualify: false,
  pets: v?.qualification?.kind === "renting" && v.qualification.pets === true,
  smokers: v?.qualification?.kind === "renting" && v.qualification.smokers === true,
  sharers: false,
  ready: false,
  walkIn: false,
})
export type Flags = ReturnType<typeof initialFlags>
function makeQualification(f: Values, b: Flags, kind: V.ListingChoice["kind"]) {
  const amount = f.budget ? Number(exactPence(f.budget)) : undefined
  return kind === "sale"
    ? {
        kind: "buying",
        ...(f.position && { buyingPosition: f.position }),
        ...(f.finance && { financialPosition: f.finance }),
        ...(f.chain && { chainStatus: f.chain }),
        proofOfFundsReady: b.ready,
        ...(amount !== undefined && { maxPricePence: amount }),
      }
    : {
        kind: "renting",
        ...(f.moveIn && { desiredMoveInDate: f.moveIn }),
        ...(f.term && { termMonths: Number(f.term) }),
        ...(f.adults && { adults: Number(f.adults) }),
        ...(f.children && { children: Number(f.children) }),
        ...(f.income && { incomePence: Number(exactPence(f.income)) }),
        ...(amount !== undefined && { maxRentPence: amount }),
        sharers: b.sharers,
        pets: b.pets,
        smokers: b.smokers,
        rightToRentReady: b.ready,
      }
}
export const recipientIds = (v: V.Viewing, role: string) =>
  role === "tenant"
    ? v.affectedOccupierPartyIds
    : role === "owner" || role === "report"
      ? v.ownerPartyIds
      : [v.applicantPartyId]
export interface Receipt {
  selected?: string
  url?: string | null
  code?: typeof V.LockboxCode.Type
  offerId?: string
}
export async function perform(
  { action, listing, viewing: v, lead }: Command,
  f: Values,
  b: Flags,
  ratings: V.ApplicantFeedback,
): Promise<Receipt> {
  const listingId = listing.id
  const access = {
    occupantType: f.occupant,
    viewingArrangements: f.arrangements,
    accessMethod: f.method,
    keySetId: f.method === "office_keys" ? f.key : null,
    occupantNoticeRequiredHours: Number(f.hours),
    viewingInstructions: f.instruction.trim(),
  }
  const guards = {
    ...(f.override && {
      overrideListingGuard: true,
      overrideReason: f.override,
      overrideNote: f.explanation,
    }),
    acknowledgeOverlaps: b.overlap,
  }
  const follow = { followUpEnabled: b.follow, ...(b.follow && { followUpDays: Number(f.days) }) }
  const schedule = () => ({
    startAt: instant(f.start),
    endAt: instant(f.end),
    ...guards,
    ...follow,
    ...(f.assigned && { assignedUserId: f.assigned }),
    backdated: b.backdated,
    notifyApplicant: b.notifyApplicant,
    notifyPropertyOwner: b.notifyOwner,
  })
  const contact = () => ({
    applicant: {
      displayName: f.name.trim(),
      ...(f.email.trim() && { email: f.email.trim() }),
      ...(f.phone.trim() && { phone: f.phone.trim() }),
    },
    source: f.source,
    ...(b.qualify && { qualification: makeQualification(f, b, listing.kind) }),
  })
  switch (action) {
    case "enquiry": {
      const data = checked(V.Enquiry, {
        listingId,
        ...contact(),
        ...(f.enquiryId.trim() && { reference: f.enquiryId.trim() }),
      })
      await rpc.agency((c) => c.ViewingRecordEnquiry(data))
      return {}
    }
    case "lockbox": {
      const data = checked(V.SetLockbox, { listingId, code: b.removeCode ? null : f.lockbox })
      await rpc.agency((c) => c.ViewingSetLockbox(data))
      return {}
    }
    case "register":
      await rpc.agency((c) =>
        c.ViewingRegisterKey(checked(V.RegisterKey, { listingId, tag: f.tag.trim() })),
      )
      return {}
    case "defaults":
      await rpc.agency((c) => c.ViewingSetDefaults(checked(V.Defaults, { listingId, access })))
      return {}
    case "add":
    case "book": {
      const mode =
        action === "add"
          ? { siteVisitId: v?.diaryEventId }
          : {
              provisional: b.provisional,
              access,
              viewingMode: f.mode,
              ...(f.mode === "block_slot" && { siteEndAt: instant(f.siteEnd) }),
              ...(f.mode !== "individual" && f.capacity && { maxCapacity: Number(f.capacity) }),
            }
      const data = checked(V.Booking, {
        ...schedule(),
        ...mode,
        listingId,
        ...(lead
          ? lead.source === "match"
            ? { source: "match", matchId: lead.id, applicantPartyId: lead.applicantPartyId }
            : { enquiryId: lead.id }
          : contact()),
      })
      const booked = await rpc.agency((c) => c.ViewingBook(data))
      return { selected: booked.id }
    }
  }
  if (!v) throw new InvalidForm("Select a viewing.")
  const target = { viewingId: v.id, version: v.version }
  const reason = f.reason.trim()
  switch (action) {
    case "reveal":
      return { code: await rpc.agency((c) => c.ViewingRevealLockbox(target)) }
    case "next": {
      const data = checked(V.FollowOn, {
        ...target,
        ...schedule(),
        provisional: b.provisional,
        access,
      })
      const booked = await rpc.agency((c) => c.ViewingBookFollowOn(data))
      return { selected: booked.id }
    }
    case "move": {
      const data = checked(V.Reschedule, {
        ...target,
        ...guards,
        ...follow,
        access,
        newStartAt: instant(f.start),
        newEndAt: instant(f.end),
        rescheduleReason: reason,
      })
      await rpc.agency((c) => c.ViewingReschedule(data))
      break
    }
    case "promote":
    case "access":
    case "correct":
    case "follow": {
      const change =
        action === "correct"
          ? { correctionReason: reason }
          : action === "follow"
            ? follow
            : {
                ...guards,
                access,
                backdated: b.backdated,
                ...(action === "promote" && { provisional: false }),
              }
      await rpc.agency((c) => c.ViewingUpdate(checked(V.Update, { ...target, ...change })))
      break
    }
    case "cancel":
      await rpc.agency((c) =>
        c.ViewingCancel(
          checked(V.Cancel, {
            ...target,
            cancelledBy: f.by,
            cancellationReason: reason,
            scope: f.scope,
            keepSiteVisitOpen: b.keep,
          }),
        ),
      )
      break
    case "attend":
      await rpc.agency((c) => c.ViewingMarkAttended({ ...target, walkIn: b.walkIn }))
      break
    case "missed":
      await rpc.agency((c) =>
        c.ViewingMarkNoShow({ ...target, ...(reason && { advanceNoShowReason: reason }) }),
      )
      break
    case "feedback": {
      const feedback = { ...ratings, internalNotes: f.privateNotes, vendorSafeSummary: f.summary }
      await rpc.agency((c) =>
        c.ViewingRecordFeedback(
          checked(V.RecordFeedback, { ...target, outcome: f.outcome, feedback }),
        ),
      )
      break
    }
    case "share":
      await rpc.agency((c) =>
        c.ViewingShareFeedbackWithOwner(
          checked(V.ShareFeedback, {
            ...target,
            vendorSafeSummary: f.summary.trim(),
            includeMarketing: b.marketing,
          }),
        ),
      )
      break
    case "offer": {
      const pence = exactPence(f.amount)
      const terms =
        listing.kind === "sale"
          ? {
              listingKind: "sale",
              amountPence: Number(pence),
              fundingType: f.funding,
              currencyCode: f.currency,
              proposedCompletionDate: f.completion || null,
            }
          : {
              listingKind: "letting",
              rentAmountPence: pence,
              desiredMoveInDate: f.moveIn,
              termMonths: f.term ? Number(f.term) : null,
              roomId: f.room || null,
              pets: b.pets,
              smokers: b.smokers,
            }
      const data = checked(V.Convert, {
        ...target,
        terms: { ...terms, conditions: f.conditions.trim() || null },
      })
      return rpc.agency((c) => c.ViewingConvertToOffer(data))
    }
    case "link": {
      const ids = recipientIds(v, f.role)
      const partyId = ids.length === 1 ? ids[0] : f.recipient
      if (!partyId || !ids.includes(partyId)) throw new InvalidForm("Choose a recipient.")
      return rpc.agency((c) =>
        c.ViewingIssueLink(
          checked(V.IssueLink, { ...target, role: f.role, partyId, revoke: b.revoke }),
        ),
      )
    }
    case "checkout":
    case "checkin":
    case "lost": {
      const keySetId = v.access.keySetId
      if (!keySetId) throw new InvalidForm("Reserve a set of keys first.")
      if (action === "checkout") {
        const expectedReturnAt = instant(f.expected)
        await rpc.agency((c) => c.ViewingCheckout({ ...target, keySetId, expectedReturnAt }))
      } else if (action === "checkin")
        await rpc.agency((c) => c.ViewingCheckin({ ...target, keySetId }))
      else
        await rpc.agency((c) =>
          c.ViewingMarkLost(checked(V.Custody, { ...target, keySetId, incidentNotes: reason })),
        )
      break
    }
    default: {
      const response =
        action === "notice"
          ? { action: "serve_occupant_notice", noticeChannel: f.channel }
          : action === "refuse"
            ? { action: "refuse_access", partyId: f.partyId }
            : action === "alternative"
              ? { action: "request_reschedule", ...(v.tenancyId && { partyId: f.partyId }) }
              : action === "tenant"
                ? {
                    action,
                    partyId: f.partyId,
                    occupantAccessMode:
                      v.access.accessMethod === "office_keys"
                        ? "permission_to_use_keys"
                        : "tenant_present",
                  }
                : { action }
      const data = checked(V.Confirm, {
        ...target,
        ...response,
        ...(reason && { evidence: reason }),
      })
      await rpc.agency((c) => c.ViewingConfirmParty(data))
    }
  }
  return { selected: v.id }
}

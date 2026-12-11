import {
  BellRingIcon,
  CalendarClockIcon,
  FileSpreadsheetIcon,
  ReceiptPoundSterlingIcon,
  ShieldCheckIcon,
  WrenchIcon,
} from "lucide-react"

import type { ShellNavGroup, ShellUser, ShellWorkspace } from "@proply/ui/components/app-shell"
import type {
  NotificationGroup,
  NotificationPrefs,
} from "@proply/ui/components/notification-matrix"

export const CONTRACTOR_WORKSPACES: ShellWorkspace[] = [
  {
    id: "repairs",
    name: "Contractor portal",
    subtitle: "Repairs and maintenance",
    initials: "CP",
    tone: "teal",
  },
]

export const CONTRACTOR_USER: ShellUser = {
  name: "Contractor",
  email: "",
  role: "Private access",
  initials: "C",
}

export type ContractorNavId =
  | "work-orders"
  | "schedule-keys"
  | "quotes-invoices"
  | "compliance-team"

export const CONTRACTOR_NAV_GROUPS: ShellNavGroup[] = [
  {
    id: "supplier-desk",
    label: "Supplier Desk",
    icon: WrenchIcon,
    items: [
      { id: "work-orders", label: "Work Orders", icon: WrenchIcon },
      { id: "schedule-keys", label: "Schedule & Keys", icon: CalendarClockIcon },
      {
        id: "quotes-invoices",
        label: "Quotes & Invoices",
        icon: ReceiptPoundSterlingIcon,
      },
      { id: "compliance-team", label: "Credentials", icon: ShieldCheckIcon },
    ],
  },
]

export interface SupplierTeamMember {
  id: string
  name: string
  role: string
  accreditation: string
  oohStandby: boolean
}

export const SUPPLIER_TEAM: SupplierTeamMember[] = [
  {
    id: "tm-1",
    name: "Callum Reid",
    role: "Director & Lead Engineer",
    accreditation: "Gas Safe #642198 / G3 Unvented",
    oohStandby: true,
  },
  {
    id: "tm-2",
    name: "Priya Nair",
    role: "Senior Heating Engineer",
    accreditation: "Gas Safe #642198 / CCN1 & CPA1",
    oohStandby: true,
  },
  {
    id: "tm-3",
    name: "Gareth Evans",
    role: "HIU & Controls Specialist",
    accreditation: "NICEIC #D610482 / Part P",
    oohStandby: false,
  },
  {
    id: "tm-4",
    name: "Hannah Brooks",
    role: "Dispatch & Accounts Coordinator",
    accreditation: "Portal Billing & Key Control",
    oohStandby: false,
  },
]

export const CONTRACTOR_NOTIFICATION_GROUPS: NotificationGroup[] = [
  {
    id: "dispatch",
    label: "Work Order Dispatch & Access",
    icon: BellRingIcon,
    events: [
      {
        id: "emergency-ooh",
        label: "24h Emergency & Out-of-Hours Dispatch",
        description: "Immediate escalation for gas leaks, no heating, or water ingress.",
        locked: { email: "Mandatory SLA alert for emergency standby suppliers" },
      },
      {
        id: "new-po",
        label: "New Direct WAL Purchase Order Issued",
        description: "Receive PO number, tenant contact details, and WAL limit.",
      },
      {
        id: "tenant-slot",
        label: "Tenant Attendance Window Confirmed or Changed",
        description: "Instant update when a tenant confirms or reschedules access.",
      },
      {
        id: "key-reminder",
        label: "Office Key Checkout & Same-Day Return Reminder",
        description: "Reminder 60 minutes before branch key desk closing.",
      },
    ],
  },
  {
    id: "finance-compliance",
    label: "Quotes, Invoices & Compliance",
    icon: FileSpreadsheetIcon,
    events: [
      {
        id: "quote-decision",
        label: "Landlord Quote Approval or Revision Request",
        description: "Notifies engineer immediately when a Quote Instead is approved.",
      },
      {
        id: "bacs-remittance",
        label: "BACS Payment Run & Remittance Advice",
        description: "Sent when cleared Net 14 funds leave the client account.",
      },
      {
        id: "cert-expiry",
        label: "Insurance & Accreditation 60/30/14-Day Expiry Warnings",
        description: "Prevents automatic dispatch blocks on PLI, Gas Safe, or NICEIC.",
        locked: { email: "Required to prevent supplier dispatch suspension" },
      },
    ],
  },
]

export const CONTRACTOR_NOTIFICATION_DEFAULTS: NotificationPrefs = {
  "emergency-ooh": { email: true, push: true, inApp: true },
  "new-po": { email: true, push: true, inApp: true },
  "tenant-slot": { email: true, push: true, inApp: true },
  "key-reminder": { email: false, push: true, inApp: true },
  "quote-decision": { email: true, push: true, inApp: true },
  "bacs-remittance": { email: true, push: false, inApp: true },
  "cert-expiry": { email: true, push: true, inApp: true },
}

export const CONTRACTOR_VIEW_TITLES: Record<ContractorNavId, string> = {
  "work-orders": "Work Orders",
  "schedule-keys": "Schedule & Keys",
  "quotes-invoices": "Quotes & Invoices",
  "compliance-team": "Credentials",
}

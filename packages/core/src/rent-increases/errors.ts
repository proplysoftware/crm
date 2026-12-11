import { RentReviewError } from "@proply/contracts/rent-increases"

export const problem = (
  code: RentReviewError["code"],
  message: string,
  status = 412,
  earliestValidEffectiveDate: string | null = null,
) => new RentReviewError({ code, message, status, earliestValidEffectiveDate })

export const invalid = (message: string) => problem("INVALID_INPUT", message, 422)
export const missing = () => problem("NOT_FOUND", "Rent review not found.", 404)
export const forbidden = () => problem("FORBIDDEN", "You cannot perform this action.", 403)
export const inactive = () =>
  problem("LINK_INACTIVE", "This link is unavailable. Ask the agency for a new link.", 410)
export const stale = () =>
  problem("STALE_REVIEW", "The review or tenancy changed. Reload before continuing.", 409)
export const duplicate = () =>
  problem("ACTIVE_RENT_INCREASE_CASE_EXISTS", "This tenancy already has an open review.", 409)
export const calendarError = () =>
  problem(
    "CALENDAR_UNAVAILABLE",
    "The service date is outside the verified bank holiday calendar.",
    503,
  )
export const unavailable = () =>
  problem("TENANCY_UNAVAILABLE", "The lettings tenancy service is unavailable.", 503)
export const billingError = () =>
  problem(
    "BILLING_UNAVAILABLE",
    "Accounts has not confirmed the rent change. The current rent remains in force.",
    503,
  )

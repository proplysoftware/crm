import { Schema } from "effect"
export * from "./money"
export class AccountingError extends Schema.TaggedError<AccountingError>()("AccountingError", {
  status: Schema.Literals([400, 403, 404, 409, 410, 412, 422, 503]),
  code: Schema.String,
  message: Schema.String,
}) {}
export * from "./documents"
export * from "./complaints"

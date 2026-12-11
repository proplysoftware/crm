import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core"

export const contacts = pgTable("contacts", {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull(),
  email: text().unique(),
  company: text(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
})

export type Contact = typeof contacts.$inferSelect
export type NewContact = typeof contacts.$inferInsert

export * from "./auth-schema"

export * from "./appraisal-schema"

export * from "./tenancy-schema"
export * from "./compliance-schema"
export * from "./lettings-schema"
export * from "./accounting-schema"
export * from "./viewing-schema"
export * from "./sales-schema"
export * from "./tenancy-lifecycle-schema"
export * from "./maintenance-schema"
export * from "./rent-increase-schema"
export * from "./payout-schema"
export * from "./arrears-schema"
export * from "./decant-schema"

import {
  type BranchId,
  BranchId as BranchIdSchema,
  type InstructionId,
  InstructionId as InstructionIdSchema,
  type IsoDate,
  IsoDate as IsoDateSchema,
  type IsoDateTime,
  IsoDateTime as IsoDateTimeSchema,
  type MediaId,
  MediaId as MediaIdSchema,
  type Pence,
  Pence as PenceSchema,
  type UserId,
  UserId as UserIdSchema,
} from "@proply/contracts/appraisal"
import { Option } from "effect"

import { DISPLAY } from "./config"

export type FieldResult<A> = { readonly ok: true; readonly value: A } | { readonly ok: false }

const fail = { ok: false } as const

function fromOption<A>(option: Option.Option<A>): FieldResult<A> {
  return Option.isSome(option) ? { ok: true, value: option.value } : fail
}

const AMOUNT_PATTERN = /^\d+(\.\d{1,2})?$/

function parsePence(input: string): FieldResult<Pence> {
  const cleaned = input.replace(/[£,\s]/g, "")
  if (!AMOUNT_PATTERN.test(cleaned)) return fail
  return fromOption(PenceSchema.makeOption(Math.round(Number(cleaned) * DISPLAY.pencePerPound)))
}

export function parseOptionalPence(input: string): FieldResult<Pence | null> {
  if (input.trim() === "") return { ok: true, value: null }
  return parsePence(input)
}

export function parseOptionalInt(input: string): FieldResult<number | null> {
  const trimmed = input.trim()
  if (trimmed === "") return { ok: true, value: null }
  if (!/^\d+$/.test(trimmed)) return fail
  return { ok: true, value: Number(trimmed) }
}

export function parseOptionalPercent(input: string): FieldResult<number | null> {
  const trimmed = input.trim()
  if (trimmed === "") return { ok: true, value: null }
  const value = Number(trimmed)
  if (!Number.isFinite(value) || value < 0 || value > 100) return fail
  return { ok: true, value }
}

export function parseIsoDate(input: string): FieldResult<IsoDate> {
  return fromOption(IsoDateSchema.makeOption(input))
}

export function parseLocalDateTime(input: string): FieldResult<IsoDateTime> {
  const date = new Date(input)
  if (input === "" || Number.isNaN(date.getTime())) return fail
  return fromOption(IsoDateTimeSchema.makeOption(date.toISOString()))
}

export function isoDateTimeFrom(date: Date): FieldResult<IsoDateTime> {
  return fromOption(IsoDateTimeSchema.makeOption(date.toISOString()))
}

export function parseInstructionId(input: string): FieldResult<InstructionId> {
  return fromOption(InstructionIdSchema.makeOption(input))
}

export function parseBranchId(input: string): FieldResult<BranchId> {
  return fromOption(BranchIdSchema.makeOption(input))
}

export function parseUserId(input: string): FieldResult<UserId> {
  return fromOption(UserIdSchema.makeOption(input))
}

export function parseMediaId(input: string): FieldResult<MediaId> {
  return fromOption(MediaIdSchema.makeOption(input))
}

export function splitList(input: string): string[] {
  return input
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
}

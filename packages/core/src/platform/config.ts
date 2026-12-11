import { SECOND_MS } from "../units"

export const IDS = {
  idBytes: 16,
  tokenBytes: 32,
} as const

export const REFERENCES = {
  digits: 6,
} as const

export const REALTIME = {
  heartbeatMs: 25 * SECOND_MS,
} as const

export const TASKS = {
  queueLimit: 200,
} as const

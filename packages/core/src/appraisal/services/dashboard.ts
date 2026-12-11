import { Effect, Schema } from "effect"

import { DashboardStats, type StaffActor } from "@proply/contracts/appraisal"
import { Database } from "@proply/db"

import { requireBranchAccess } from "../../platform/policy"
import { decodeStored } from "../../platform/stored"
import { DASHBOARD, MONEY } from "../config"
import { addLondonDays, londonDayStart } from "../domain"
import { preconditionFailed } from "../domain/failures"

const Rate = Schema.NullOr(Schema.Finite)

const StatsRows = Schema.Array(
  Schema.Struct({
    valuations_booked: Schema.Int,
    packs_sent: Schema.Int,
    pack_open_rate: Rate,
    questionnaire_rate: Rate,
    proposals_published: Schema.Int,
    proposal_open_rate: Rate,
    instruction_rate: Rate,
    instruction_rate_opened: Rate,
    instruction_rate_unopened: Rate,
  }),
)

const CompetitorRows = Schema.Array(Schema.Struct({ agency: Schema.String, count: Schema.Int }))

export const dashboardStats = Effect.fn("Dashboard.stats")(function* (
  actor: StaffActor,
  input: { readonly branchId?: string; readonly from: string; readonly to: string },
) {
  if (input.branchId !== undefined) yield* requireBranchAccess(actor, input.branchId)
  if (input.from > input.to) {
    return yield* preconditionFailed("INVALID_TRANSITION", "The period ends before it starts.", [
      "to",
    ])
  }
  const branchIds = input.branchId === undefined ? [...actor.branchIds] : [input.branchId]
  const periodStart = londonDayStart(input.from)
  const periodEnd = londonDayStart(addLondonDays(input.to, 1))
  const db = yield* Database
  const sql = db.$client
  const scale = MONEY.percentPerWhole
  const decimals = DASHBOARD.percentDecimals
  const rate = (condition: string) =>
    sql.unsafe(
      `round((${scale}.0 * count(*) FILTER (WHERE ${condition}) / nullif(count(*), 0))::numeric, ${decimals})::float8`,
    )

  const empty = {
    valuations_booked: 0,
    packs_sent: 0,
    pack_open_rate: null,
    questionnaire_rate: null,
    proposals_published: 0,
    proposal_open_rate: null,
    instruction_rate: null,
    instruction_rate_opened: null,
    instruction_rate_unopened: null,
  }

  const [stats, competitors] =
    branchIds.length === 0
      ? [empty, []]
      : yield* Effect.all(
          [
            sql`
              WITH scope AS (
                SELECT v.id, v.created_at, v.appointment_status
                FROM valuations v
                WHERE v.organisation_id = ${actor.organisationId}
                  AND v.branch_id IN ${sql.in(branchIds)}
              ),
              packs AS (
                SELECT p.valuation_id,
                  bool_or(p.first_viewed_at IS NOT NULL) AS opened,
                  bool_or(p.questionnaire_completed_at IS NOT NULL) AS answered
                FROM pre_valuation_packs p
                JOIN scope s ON s.id = p.valuation_id
                WHERE p.sent_at >= ${periodStart} AND p.sent_at < ${periodEnd}
                GROUP BY p.valuation_id
              ),
              proposals AS (
                SELECT r.valuation_id, bool_or(r.proposal_opened_at IS NOT NULL) AS opened
                FROM valuation_report_versions r
                JOIN scope s ON s.id = r.valuation_id
                WHERE r.published_at >= ${periodStart} AND r.published_at < ${periodEnd}
                GROUP BY r.valuation_id
              ),
              visited AS (
                SELECT s.id,
                  EXISTS (
                    SELECT 1 FROM valuation_legs l
                    WHERE l.valuation_id = s.id AND l.leg_status = 'instructed'
                  ) AS instructed,
                  EXISTS (
                    SELECT 1 FROM pre_valuation_packs p
                    WHERE p.valuation_id = s.id AND p.first_viewed_at IS NOT NULL
                  ) AS pack_opened
                FROM scope s
                WHERE s.created_at >= ${periodStart} AND s.created_at < ${periodEnd}
                  AND s.appointment_status = 'completed'
              )
              SELECT
                (SELECT count(*)::int FROM scope
                  WHERE created_at >= ${periodStart} AND created_at < ${periodEnd}) AS valuations_booked,
                (SELECT count(*)::int FROM packs) AS packs_sent,
                (SELECT ${rate("opened")} FROM packs) AS pack_open_rate,
                (SELECT ${rate("answered")} FROM packs) AS questionnaire_rate,
                (SELECT count(*)::int FROM proposals) AS proposals_published,
                (SELECT ${rate("opened")} FROM proposals) AS proposal_open_rate,
                (SELECT ${rate("instructed")} FROM visited) AS instruction_rate,
                (SELECT ${rate("instructed")} FROM visited WHERE pack_opened) AS instruction_rate_opened,
                (SELECT ${rate("instructed")} FROM visited WHERE NOT pack_opened) AS instruction_rate_unopened
            `.pipe(
              Effect.flatMap(Schema.decodeUnknownEffect(StatsRows)),
              Effect.map((rows) => rows[0] ?? empty),
            ),
            sql`
              SELECT l.lost_detail->>'competitorAgency' AS agency, count(*)::int AS count
              FROM valuation_legs l
              JOIN valuations v ON v.id = l.valuation_id
              WHERE v.organisation_id = ${actor.organisationId}
                AND v.branch_id IN ${sql.in(branchIds)}
                AND l.leg_status = 'lost'
                AND coalesce(btrim(l.lost_detail->>'competitorAgency'), '') <> ''
                AND (l.lost_detail->>'lostAt')::timestamptz >= ${periodStart}
                AND (l.lost_detail->>'lostAt')::timestamptz < ${periodEnd}
              GROUP BY 1
              ORDER BY 2 DESC, 1
              LIMIT ${DASHBOARD.maxCompetitors}
            `.pipe(Effect.flatMap(Schema.decodeUnknownEffect(CompetitorRows))),
          ],
          { concurrency: "unbounded" },
        ).pipe(Effect.orDie)

  return yield* decodeStored(DashboardStats, {
    table: "valuations",
    rowId: `${actor.organisationId}:${input.from}:${input.to}`,
  })({
    periodFrom: input.from,
    periodTo: input.to,
    valuationsBooked: stats.valuations_booked,
    packsSent: stats.packs_sent,
    packOpenRatePercent: stats.pack_open_rate,
    questionnaireCompletionPercent: stats.questionnaire_rate,
    proposalsPublished: stats.proposals_published,
    proposalOpenRatePercent: stats.proposal_open_rate,
    instructionRatePercent: stats.instruction_rate,
    instructionRateWithPackOpenedPercent: stats.instruction_rate_opened,
    instructionRateWithoutPackOpenedPercent: stats.instruction_rate_unopened,
    lostToCompetitors: competitors,
  }).pipe(Effect.orDie)
})

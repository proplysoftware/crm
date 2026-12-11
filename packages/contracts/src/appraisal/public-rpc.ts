import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"

import * as E from "./enums"
import { PublicError } from "./errors"
import * as M from "./models"
import * as P from "./primitives"

export const PublicPack = Schema.Struct({
  token: P.PublicToken,
  status: E.PackStatus,
  snapshot: M.PackSnapshot,
  questionnaireCompleted: Schema.Boolean,
  questionnaire: Schema.NullOr(M.OwnerQuestionnaire),
  rebookRequested: Schema.Boolean,
  appointmentCancelled: Schema.Boolean,
})
export type PublicPack = typeof PublicPack.Type

export const PublicReport = Schema.Struct({
  token: P.PublicToken,
  brandName: P.ShortText,
  brandLogoUrl: Schema.NullOr(Schema.String),
  branchPhone: Schema.NullOr(Schema.String),
  branchEmail: Schema.NullOr(Schema.String),
  ownerName: P.ShortText,
  address: M.Address,
  valuerNames: Schema.Array(P.ShortText),
  versionNumber: Schema.Int,
  publishedAt: P.IsoDateTime,
  mode: E.ReportMode,
  legs: Schema.Array(M.ReportLegContent),
  sellVsLet: Schema.NullOr(M.SellVsLet),
  vatRateBps: Schema.Int,
  marketingPlanCopy: P.LongText,
  attributions: Schema.Array(Schema.String),
})
export type PublicReport = typeof PublicReport.Type

const call = <
  const Tag extends string,
  Payload extends Schema.Struct.Fields,
  Success extends Schema.Top,
>(
  tag: Tag,
  payload: Payload,
  success: Success,
) => Rpc.make(tag, { payload, success, error: PublicError })

export class PublicAppraisalRpcs extends RpcGroup.make(
  call("PublicPackGet", { token: P.PublicToken }, PublicPack),
  call(
    "PublicPackTrackSection",
    { token: P.PublicToken, section: M.PackBlockKey },
    Schema.Struct({ ok: Schema.Boolean }),
  ),
  call(
    "PublicPackSubmitQuestionnaire",
    {
      token: P.PublicToken,
      answers: M.OwnerQuestionnaire,
      documentNames: Schema.Array(Schema.String),
    },
    PublicPack,
  ),
  call(
    "PublicPackRequestRebook",
    { token: P.PublicToken, preferredTimes: P.LongText },
    Schema.Struct({ ok: Schema.Boolean }),
  ),
  call("PublicReportGet", { token: P.PublicToken }, PublicReport),
  call(
    "PublicReportRespond",
    {
      token: P.PublicToken,
      leg: E.LegKind,
      response: E.OwnerResponse,
      message: Schema.NullOr(P.LongText),
    },
    PublicReport,
  ),
) {}

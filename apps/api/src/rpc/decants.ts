import { Effect, Layer } from "effect"
import { RpcServer } from "effect/rpc"
import { AuthenticatedUser } from "@proply/contracts/appraisal"
import { DecantRpcs, type Change } from "@proply/contracts/decants"
import * as D from "@proply/core/decants"
import { StaffSessionLive, SignedInSessionLive } from "@proply/core/platform"
import { withActor } from "./shared"

const session = <A, E, R>(run: (user: AuthenticatedUser["Service"]) => Effect.Effect<A, E, R>) =>
  Effect.flatMap(Effect.service(AuthenticatedUser), run)
const change = (input: Change) => withActor((actor) => D.execute(actor, input))
const handlers = DecantRpcs.toLayer({
  "decant.listCases": (input) => withActor((actor) => D.listCases(actor, input)),
  "decant.getCase": ({ id }) => withActor((actor) => D.getCase(actor, id)),
  "decant.searchTenancies": ({ query, branchId }) =>
    withActor((actor) => D.searchTenancies(actor, query, branchId)),
  "decant.listExpenses": ({ id }) =>
    withActor((actor) => Effect.map(D.getCase(actor, id), (d) => d.item.expenses)),
  "decant.getInsurerClaim": ({ id }) =>
    withActor((actor) => Effect.map(D.getCase(actor, id), (d) => d.item.policy)),
  "decant.createCase": (input) => withActor((actor) => D.createCase(actor, input)),
  "decant.execute": change,
  "decant.issueLink": (input) => withActor((actor) => D.issueLink(actor, input)),
  "decant.download": (input) => withActor((actor) => D.download(actor, input)),
  "decant.requestSignatures": (input) => withActor((actor) => D.requestSignatures(actor, input)),
  "decant.attach": (input) => withActor((actor) => D.attach(actor, input)),
  "decant.generateDocument": (input) => withActor((actor) => D.generateDocument(actor, input)),
  "residentPortal.getDecantCase": () => session(D.residentCases),
  "residentPortal.submitDecantReceipt": (input) => session((user) => D.residentChange(user, input)),
  "residentPortal.replyToOffer": (input) => session((user) => D.residentChange(user, input)),
  "residentPortal.attachReceipt": (input) => session((user) => D.attach(user, input)),
  "decant.publicView": ({ token }) => D.publicView(token),
  "decant.publicReply": ({ token, reply }) => D.publicReply(token, reply),
  "decant.update": change,
  "decant.recordMandate": change,
  "decant.requestAuthorisation": change,
  "decant.authoriseEmergencyOverride": change,
  "decant.recordAuthorisation": change,
  "decant.ratify": change,
  "decant.cancelCase": change,
  "decant.startSourcing": change,
  "decant.recordSuitabilityOffer": change,
  "decant.respondToOffer": change,
  "decant.electSelfSource": change,
  "decant.sendDecantAgreement": change,
  "decant.recordAgreement": change,
  "decant.confirmPlacement": change,
  "decant.returnKeys": change,
  "decant.requestExtension": change,
  "decant.decideExtension": change,
  "decant.transferAccommodation": change,
  "decant.confirmTransfer": change,
  "decant.completeInsituWorks": change,
  "decant.markReadyForReturn": change,
  "decant.startHabitabilitySignOff": change,
  "decant.failHabitabilitySignOff": change,
  "decant.completeReturn": change,
  "decant.initiatePermanentRehousing": change,
  "decant.escalateToPermanent": change,
  "decant.completePermanentRehousing": change,
  "decant.logExpense": change,
  "decant.approveExpense": change,
  "decant.rejectExpense": change,
  "decant.reimburse": change,
  "decant.upsertInsurerClaim": change,
  "decant.settleInsurerClaim": change,
  "decant.recordLiability": change,
  "decant.recordInspection": change,
  "decant.setComplaint": change,
  "decant.startCostReconciliation": change,
  "decant.closeCase": change,
})
export const DecantRpcLive = RpcServer.layerHttp({
  group: DecantRpcs,
  path: "/rpc/decants",
  protocol: "http",
}).pipe(Layer.provide(handlers), Layer.provide([StaffSessionLive, SignedInSessionLive]))

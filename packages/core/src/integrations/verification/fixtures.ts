export const diditSessionCreated = {
  session_id: "4c5c7f3a-1f82-4f3b-8d8e-1a8d2d2f9b7a",
  session_kind: "user",
  session_number: 1024,
  session_token: "3FaJ9wLqX2Mz",
  url: "https://verify.didit.me/session/3FaJ9wLqX2Mz",
  status: "Not Started",
  workflow_id: "11111111-2222-3333-4444-555555555555",
  vendor_data: "ver_123",
}

export const diditApproved = {
  session_id: "4c5c7f3a-1f82-4f3b-8d8e-1a8d2d2f9b7a",
  session_kind: "user",
  session_number: 1024,
  session_url: "https://verify.didit.me/session/3FaJ9wLqX2Mz",
  status: "Approved",
  workflow_id: "11111111-2222-3333-4444-555555555555",
  vendor_data: "ver_123",
  features: "ID_VERIFICATION,LIVENESS,FACE_MATCH,AML",
  id_verifications: [
    {
      node_id: "feature_ocr_1",
      status: "Approved",
      document_type: "Passport",
      full_name: "Alex Sample",
      barcodes: [],
    },
  ],
  liveness_checks: [{ node_id: "feature_liveness_1", status: "Approved", score: 0.98 }],
  face_matches: [{ node_id: "feature_face_match_1", status: "Approved", score: 0.94 }],
  aml_screenings: [
    { node_id: "feature_aml_1", status: "Approved", total_hits: 0, score: 0, hits: [] },
  ],
  phone_verifications: [],
  email_verifications: [],
  reviews: [],
  contact_details: { email: "alex.sample@example.com", phone: null },
  expected_details: null,
  metadata: {},
  callback: null,
  created_at: "2026-04-16T10:00:00Z",
  expires_at: "2026-04-23T10:00:00Z",
}

const pepHit = {
  id: "Q7XW3-aml-hit-1",
  caption: "Alex Sample",
  match: true,
  target: true,
  match_score: 86.4,
  risk_score: 42.7,
  datasets: ["PEP Level 2"],
  properties: { name: ["Alex Sample"], birthDate: ["1990-05-12"] },
  url: "https://example.org/registry/entities/Q7XW3",
  first_seen: "2023-11-02T00:00:00Z",
  last_seen: "2026-05-01T00:00:00Z",
  review_status: "Unreviewed",
}

export const diditPepInReview = {
  ...diditApproved,
  status: "In Review",
  aml_screenings: [
    {
      status: "In Review",
      total_hits: 1,
      entity_type: "person",
      hits: [pepHit],
      score: 42.7,
      screened_data: { full_name: "Alex Sample", date_of_birth: "1990-05-12" },
      is_ongoing_monitoring_enabled: false,
      node_id: "first_aml",
      warnings: [],
    },
  ],
}

export const diditSanctionsHit = (reviewStatus: string) => ({
  ...diditApproved,
  status: "Declined",
  aml_screenings: [
    {
      status: "Declined",
      total_hits: 2,
      hits: [
        { ...pepHit, datasets: ["Sanctions"], review_status: reviewStatus },
        { ...pepHit, id: "other", datasets: ["Adverse Media"], review_status: "Unreviewed" },
      ],
    },
  ],
})

export const diditDeclinedIdentity = {
  ...diditApproved,
  status: "Declined",
  id_verifications: [{ status: "Declined", document_type: "Passport" }],
}

export const diditInProgress = {
  session_id: "4c5c7f3a-1f82-4f3b-8d8e-1a8d2d2f9b7a",
  status: "In Progress",
  vendor_data: "ver_123",
  id_verifications: [{ status: "Approved" }],
  liveness_checks: [{ status: "Not Started" }],
  aml_screenings: null,
}

export const diditWebhookBody = {
  event_id: "9c0c8b8a-1111-4222-9333-444444444444",
  webhook_type: "status.updated",
  timestamp: 1_774_970_000,
  created_at: 1_774_969_994,
  application_id: "11111111-2222-3333-4444-555555555555",
  environment: "live",
  sandbox_scenario: null,
  session_id: "4c5c7f3a-1f82-4f3b-8d8e-1a8d2d2f9b7a",
  workflow_id: "11111111-2222-3333-4444-555555555555",
  workflow_version: 3,
  vendor_data: "ver_123",
  metadata: { branch: "Café Row", score: 0.5 },
  status: "Approved",
}

export const trustIdLogin = {
  Success: true,
  Message: "Operation executed successfully.",
  SessionId: "session-abc",
  Configuration: [{ key: "autoDeleteEnabled", Value: "False" }],
  User: { Username: "api-user" },
  Branch: null,
  Organisation: null,
  DesktopClientDenied: false,
  IncompatibleServiceVersion: false,
  LockedUserAccount: false,
  NewPasswordRequired: false,
  RemainingCredits: null,
  ServerApiVersion: "1.0",
  VpeName: "Cloud",
}

export const trustIdGuestLink = {
  Success: true,
  Message: "Operation executed successfully.",
  LinkUrl: "https://cloud.trustid.co.uk/guest/abc123",
}

export const trustIdContainer = (overrides: {
  readonly OverallStatus?: number | string
  readonly LivenessTestResult?: number
  readonly documentStatuses?: ReadonlyArray<{
    readonly OperatorStatus: number
    readonly AuditorStatus: number
  }>
  readonly pepAndSanctions?: {
    readonly DetailedResult: string
    readonly ValidationOutcome: number
  } | null
}) => ({
  Success: true,
  Message: "Operation executed successfully.",
  Container: {
    Id: "54eaaf9a-40a0-4e46-a156-d28299f3b6f3",
    BranchId: "branch-1",
    CreatedAt: "/Date(1646838015063+0000)/",
    OverallStatus: overrides.OverallStatus ?? 0,
    ...(overrides.LivenessTestResult === undefined
      ? {}
      : { LivenessTestResult: overrides.LivenessTestResult, LivenessTestScore: 0.91 }),
    Documents: (overrides.documentStatuses ?? [{ OperatorStatus: 1, AuditorStatus: 0 }]).map(
      (status, index) => ({ Id: `doc-${index}`, DocumentName: "Passport", ...status }),
    ),
    DocumentContainerValidationList:
      overrides.pepAndSanctions === null
        ? []
        : [
            {
              ActionsText: null,
              DetailedResult: "No IDV/PEP Match",
              DisplayName: "Kyc Aml Check",
              DocumentContainerId: "54eaaf9a-40a0-4e46-a156-d28299f3b6f3",
              Name: "KycAmlCheck",
              ValidationOutcome: 4,
            },
            {
              ActionsText: null,
              DetailedResult:
                overrides.pepAndSanctions?.DetailedResult ?? "No PEP or Sanctions Match",
              DisplayName: "Pep And Sanction Check",
              DocumentContainerId: "54eaaf9a-40a0-4e46-a156-d28299f3b6f3",
              Name: "PepAndSanctionCheck",
              ValidationOutcome: overrides.pepAndSanctions?.ValidationOutcome ?? 4,
            },
          ],
  },
})

export const trustIdResultCallback = (reference: string | null) => ({
  Callback: {
    Aborted: false,
    CallbackAt: "/Date(1646838015063+0000)/",
    CallbackId: "db051177-e0ab-4eb8-8bc6-4fdcbb5e9be1",
    CallbackStatusCode: 0,
    CallbackUrl: "https://proply.example/public/v1/webhooks/verification/trustid",
    ErrorMessage: null,
    ProcessName: "DataAccess.PublishDocumentContainer",
    RetryCounter: 1,
    ScheduledAt: "/Date(1646838005037+0000)/",
    State: 5,
    UpdatedAt: "/Date(1646838015037+0000)/",
    WorkflowName: "AutoReferral",
    WorkflowState: "Stop",
    WorkflowStorage: [
      { Key: "ContainerId", Value: "54eaaf9a-40a0-4e46-a156-d28299f3b6f3" },
      { Key: "DocumentId", Value: null },
      { Key: "ClientApplicationReference", Value: reference },
    ],
  },
  Response: {
    AccessDenied: false,
    CallbackId: null,
    Locked: false,
    Message: "Operation executed successfully.",
    SessionExpired: false,
    Success: true,
    VpeUnreachable: false,
    AutoReferred: false,
    ContainerId: "54eaaf9a-40a0-4e46-a156-d28299f3b6f3",
    DocumentReplaced: false,
    MergeContainers: false,
    Merged: false,
  },
})

---
title: Identity, AML and sanctions providers
description: Choose how owner identity, AML and Right to Rent checks are run.
---

Proply checks each person who must be verified: owners, attorneys, executors, directors and beneficial owners. Manual checks always work. Didit and TrustID are optional and turn on when their variables are set in the root `.env`. A missing value turns that provider off and never stops the app starting.

The admin integrations screen and `GET /api/v1/system/capabilities` show which providers are on.

Provider facts were checked in December 2026. Re-check terms and certification before you rely on them.

## Providers

| Provider | What it does                                                                  | Cost                                         | Certified for            |
| -------- | ----------------------------------------------------------------------------- | -------------------------------------------- | ------------------------ |
| Manual   | Staff upload ID, proof of address and sanctions search evidence               | Free                                         | Owner AML, Right to Rent |
| Didit    | Hosted ID document, liveness and face match, plus sanctions and PEP screening | Self-serve, free sandbox, pay per check      | Owner AML                |
| TrustID  | Guest-link ID document checks; UK certified identity service provider         | Commercial contract, test account on request | Owner AML, Right to Rent |

A provider can only be chosen for a use it is certified for. Didit is not on the UK DVS register, so it cannot be used for Right to Rent.

## Default provider

```bash
VERIFICATION_DEFAULT_PROVIDER=manual
```

Set `manual`, `didit` or `trustid`. Admins can override it per use in settings. If the chosen provider is not configured, Proply uses manual.

## How a check runs

1. Staff request a check for a person. Proply creates the provider session or guest link.
2. Proply sends the link with its own email or SMS, or staff copy it. Provider emails are switched off so every message carries the agency's brand.
3. The provider calls `POST /public/v1/webhooks/verification/{provider}`. Proply checks the call is genuine, then fetches the result from the provider. The webhook body is never trusted on its own.
4. The result becomes an identity outcome (passed, refer, failed), a sanctions outcome (clear, possible match, confirmed match) and a PEP flag.
5. An hourly job polls pending checks in case a webhook was missed.

## Didit

1. Sign up in the Didit Business Console. A free sandbox is available.
2. Create a workflow with ID document, liveness, face match and AML screening steps. Copy its workflow ID.
3. Under Developers, create an API key.
4. Under API and Webhooks, add a destination with your URL `https://<your-api>/public/v1/webhooks/verification/didit`, subscribe it to session status events, and copy its signing secret.
5. Set:

   ```bash
   DIDIT_API_KEY=your-api-key
   DIDIT_WORKFLOW_ID=your-workflow-id
   DIDIT_WEBHOOK_SECRET=your-signing-secret
   ```

Didit is on when the API key and workflow ID are set. Without the signing secret, webhooks are rejected and results arrive through the hourly poll.

Proply verifies the `X-Signature-V2` header and rejects requests older than 5 minutes. The Proply verification ID is sent as `vendor_data`, so each Didit session links back to one check.

### Ongoing monitoring

```bash
DIDIT_AML_MONITORING_ENABLED=true
```

Owners with an active instruction are enrolled in Didit's daily re-screening and removed when the instruction ends. A new sanctions or PEP hit starts the compliance review. Monitoring is billed per person per year by Didit.

## TrustID

1. Ask TrustID for an account (a test account is available on request) and an API key.
2. Ask for an API user and note the server address for your account.
3. Optionally note the branch that guest applications should belong to.
4. Set:

   ```bash
   TRUSTID_BASE_URL=https://your-trustid-server
   TRUSTID_API_KEY=your-api-key
   TRUSTID_USERNAME=api-user
   TRUSTID_PASSWORD=api-password
   TRUSTID_BRANCH_ID=optional-branch-id
   ```

TrustID is on when the server address, API key, username and password are set. Without a branch ID, guest applications go to the API user's branch.

Guest links need the person's email address. Proply creates the link with TrustID's email switched off and sends it itself. Each link carries its own callback address and a signed authorization header, so Proply can tell a genuine callback from a forged one. When the result is ready, Proply logs in and reads it from TrustID.

PEP and sanctions results appear only when your TrustID account has its KYC and AML check turned on. Without it, the sanctions outcome stays pending and staff screen the person manually.

## Manual checks

Always available. Staff upload the evidence and record the outcome. When the branch setting `manualAmlFourEyes` is on, a second member of staff must confirm.

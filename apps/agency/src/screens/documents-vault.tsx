import {
  ArrowLeftIcon,
  CheckCircle2Icon,
  ClockIcon,
  FileCheck2Icon,
  FolderOpenIcon,
  SendIcon,
  ShieldCheckIcon,
} from "lucide-react"
import type React from "react"
import { useState } from "react"

import { Badge } from "@proply/ui/components/badge"
import { Button } from "@proply/ui/components/button"
import { Card, CardDescription, CardHeader, CardPanel, CardTitle } from "@proply/ui/components/card"
import { Drive, type FileFolder } from "@proply/ui/components/drive"
import { FolderView } from "@proply/ui/components/folder-view"
import { InkStamp, StampSurface } from "@proply/ui/components/ink-stamp"
import { PageHeader } from "@proply/ui/components/page-header"
import { SignaturePad } from "@proply/ui/components/signature-pad"
import { toastManager } from "@proply/ui/components/toast"
import { UploadTray } from "@proply/ui/components/upload-tray"

import {
  type EsignEnvelopeRecord,
  INITIAL_ESIGN_ENVELOPES,
  INITIAL_VAULT_UPLOADS,
  VAULT_FOLDER_DETAILS,
  VAULT_FOLDERS,
  VAULT_MERGE_TEMPLATES,
  type VaultFolderDetail,
} from "../data/platform-hubs"

export interface DocumentsVaultScreenProps {
  branchId?: string
}

const DEFAULT_FOLDER_ID = "folder-mount-st"

function buildFallbackFolderDetail(folder: FileFolder): VaultFolderDetail {
  return {
    path: ["Document Vault", "Agency Records"],
    name: folder.name,
    members: folder.members,
    files: [
      {
        id: `${folder.id}-summary`,
        name: `${folder.name} - Index.pdf`,
        kind: "pdf",
        size: "420 KB",
        editedBy: folder.members[0] ?? "CD",
        edited: "Today",
      },
      {
        id: `${folder.id}-pack`,
        name: "Signed Audit Certificate.pdf",
        kind: "pdf",
        size: "310 KB",
        editedBy: folder.members[0] ?? "CD",
        edited: "Yesterday",
      },
    ],
    subfolders: [],
  }
}

function notifyUploadComplete(files: File[]) {
  toastManager.add({
    title: "Vault upload initiated",
    description: `Uploading ${files.length} file${files.length === 1 ? "" : "s"} to encrypted presigned S3 storage.`,
    type: "info",
  })
}

export function DocumentsVaultScreen(_props: DocumentsVaultScreenProps): React.ReactElement {
  const [openedFolder, setOpenedFolder] = useState<FileFolder | null>(null)
  const [envelopes, setEnvelopes] = useState<EsignEnvelopeRecord[]>(INITIAL_ESIGN_ENVELOPES)
  const [selectedEnvelopeId, setSelectedEnvelopeId] = useState<string>(
    INITIAL_ESIGN_ENVELOPES[0]?.id ?? "env-01",
  )
  const [stampCounter, setStampCounter] = useState<Record<string, number>>({
    "env-02": 1,
    "env-04": 1,
  })

  const selectedEnvelope = envelopes.find((item) => item.id === selectedEnvelopeId) ?? envelopes[0]

  const activeFolderDetail = openedFolder
    ? (VAULT_FOLDER_DETAILS[openedFolder.id] ?? buildFallbackFolderDetail(openedFolder))
    : null

  const activeEnvelopesCount = envelopes.filter((item) => item.status !== "completed").length
  const completedEnvelopesCount = envelopes.filter((item) => item.status === "completed").length

  const handleOpenFolder = (folder: FileFolder) => {
    setOpenedFolder(folder)
  }

  const handleQuickOpenCompliance = () => {
    const complianceFolder =
      VAULT_FOLDERS.find((folder) => folder.id === "folder-compliance") ?? VAULT_FOLDERS[0] ?? null
    setOpenedFolder(complianceFolder)
  }

  const handleQuickOpenMountStreet = () => {
    const mountFolder =
      VAULT_FOLDERS.find((folder) => folder.id === DEFAULT_FOLDER_ID) ?? VAULT_FOLDERS[0] ?? null
    setOpenedFolder(mountFolder)
  }

  const handleSignEnvelope = (envelope: EsignEnvelopeRecord, signedAt: Date) => {
    const formattedTime = new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(signedAt)

    setEnvelopes((current) =>
      current.map((item) => {
        if (item.id !== envelope.id) return item
        return {
          ...item,
          status: "completed",
          completedAt: formattedTime,
          signers: item.signers.map((signer) =>
            signer.status === "pending"
              ? {
                  ...signer,
                  status: "signed",
                  signedAt: formattedTime,
                  ipAddress: "185.44.112.90",
                }
              : signer,
          ),
        }
      }),
    )

    setStampCounter((current) => ({
      ...current,
      [envelope.id]: (current[envelope.id] ?? 0) + 1,
    }))

    toastManager.add({
      title: "Envelope executed and sealed",
      description: `${envelope.reference} stamped with SHA-256 verification audit certificate.`,
      type: "success",
    })
  }

  const handleClearSignature = (envelope: EsignEnvelopeRecord) => {
    setEnvelopes((current) =>
      current.map((item) => {
        if (item.id !== envelope.id) return item
        const original = INITIAL_ESIGN_ENVELOPES.find((seed) => seed.id === envelope.id)
        return original ?? item
      }),
    )
    setStampCounter((current) => {
      const next = { ...current }
      delete next[envelope.id]
      return next
    })
  }

  const handleCreateEnvelope = () => {
    const pendingEnvelope = envelopes.find((item) => item.status !== "completed")
    if (pendingEnvelope) {
      setSelectedEnvelopeId(pendingEnvelope.id)
    }
    toastManager.add({
      title: "Envelope ready for counter-signature",
      description: "Scroll to the E-Sign Workbench below to capture signature and SHA-256 seal.",
      type: "info",
    })
  }

  const activeStampKey =
    selectedEnvelope && selectedEnvelope.status === "completed"
      ? `${selectedEnvelope.id}-${stampCounter[selectedEnvelope.id] ?? 1}`
      : null

  return (
    <div className="flex flex-col gap-6 p-6">
      <PageHeader
        actions={
          <>
            {openedFolder ? (
              <Button onClick={() => setOpenedFolder(null)} size="sm" variant="outline">
                <ArrowLeftIcon />
                Back to Vault home
              </Button>
            ) : (
              <Button onClick={handleQuickOpenMountStreet} size="sm" variant="outline">
                <FolderOpenIcon />
                Explore 14 Mount St
              </Button>
            )}
            <Button onClick={handleCreateEnvelope} size="sm">
              <SendIcon />
              Counter-sign envelope
            </Button>
          </>
        }
        badge={
          <div className="flex items-center gap-1.5">
            <Badge size="sm" variant="info">
              {activeEnvelopesCount} awaiting signature
            </Badge>
            <Badge size="sm" variant="success">
              {completedEnvelopesCount} SHA-256 verified
            </Badge>
          </div>
        }
        description="Polymorphic UK document vault, typed merge templates (TOB, AST, Form 4A, MoS) and sequential or parallel e-sign envelopes."
        title="Documents & E-Sign Vault"
      />

      <section aria-label="Document vault explorer" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={() => setOpenedFolder(null)}
              size="xs"
              variant={openedFolder === null ? "secondary" : "outline"}
            >
              Vault Home & Templates
            </Button>
            <Button
              onClick={handleQuickOpenMountStreet}
              size="xs"
              variant={openedFolder?.id === "folder-mount-st" ? "secondary" : "outline"}
            >
              14 Mount Street, W1K
            </Button>
            <Button
              onClick={handleQuickOpenCompliance}
              size="xs"
              variant={openedFolder?.id === "folder-compliance" ? "secondary" : "outline"}
            >
              Statutory Compliance (CP12, EICR, EPC)
            </Button>
          </div>
          <span className="text-muted-foreground text-xs">
            Presigned S3 storage with MIME allowlist and 30 MB cap
          </span>
        </div>

        <div className="overflow-hidden rounded-2xl border">
          {openedFolder && activeFolderDetail ? (
            <FolderView
              className="h-[640px]"
              files={activeFolderDetail.files}
              folders={activeFolderDetail.subfolders}
              key={openedFolder.id}
              me="CD"
              members={activeFolderDetail.members}
              name={activeFolderDetail.name}
              path={activeFolderDetail.path}
              workspace="Proply Vault"
            />
          ) : (
            <Drive
              className="h-[640px]"
              folders={VAULT_FOLDERS}
              onOpenFolder={handleOpenFolder}
              templates={VAULT_MERGE_TEMPLATES}
              title="Agency Document Vault"
              totalGb={250}
              usedGb={68.4}
              workspace="Proply Vault"
            />
          )}
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-12">
        <Card className="xl:col-span-8">
          <CardHeader className="border-b">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>E-Sign Envelopes & Audit Seal</CardTitle>
                <CardDescription>
                  Sequential and parallel multi-party execution with IP logging and SHA-256
                  integrity hashing.
                </CardDescription>
              </div>
              <Badge size="sm" variant="outline">
                {selectedEnvelope?.routingMode ?? "Sequential"} routing
              </Badge>
            </div>
          </CardHeader>
          <CardPanel className="grid gap-5 lg:grid-cols-12">
            <div className="flex flex-col gap-2 lg:col-span-5">
              {envelopes.map((envelope) => {
                const isSelected = envelope.id === selectedEnvelope?.id
                const isCompleted = envelope.status === "completed"
                return (
                  <button
                    className={`flex flex-col gap-1.5 rounded-xl border p-3 text-left transition-colors ${
                      isSelected
                        ? "border-primary/40 bg-accent/60"
                        : "bg-card hover:border-foreground/20 hover:bg-accent/30"
                    }`}
                    key={envelope.id}
                    onClick={() => setSelectedEnvelopeId(envelope.id)}
                    type="button"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-muted-foreground text-xs">
                        {envelope.reference}
                      </span>
                      <Badge size="sm" variant={isCompleted ? "success" : "warning"}>
                        {isCompleted ? "Executed" : "In progress"}
                      </Badge>
                    </div>
                    <span className="font-medium text-sm">{envelope.title}</span>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground text-xs">
                      <span>{envelope.propertyAddress}</span>
                      <Badge size="sm" variant="secondary">
                        {envelope.documentType}
                      </Badge>
                    </div>
                  </button>
                )
              })}
            </div>

            {selectedEnvelope && (
              <div className="flex flex-col gap-4 lg:col-span-7">
                <StampSurface className="rounded-xl border bg-muted/25 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center gap-2">
                        <FileCheck2Icon className="size-4 text-primary" />
                        <span className="font-semibold text-sm">{selectedEnvelope.title}</span>
                      </div>
                      <span className="text-muted-foreground text-xs">
                        {selectedEnvelope.propertyAddress}
                      </span>
                    </div>
                    <Badge size="sm" variant="outline">
                      {selectedEnvelope.routingMode}
                    </Badge>
                  </div>

                  <div className="mt-4 flex flex-col gap-2">
                    {selectedEnvelope.signers.map((signer) => (
                      <div
                        className="flex items-center justify-between gap-3 rounded-lg border bg-card px-3 py-2 text-xs"
                        key={signer.id}
                      >
                        <div className="flex items-center gap-2">
                          {signer.status === "signed" ? (
                            <CheckCircle2Icon className="size-4 text-success" />
                          ) : (
                            <ClockIcon className="size-4 text-warning" />
                          )}
                          <div className="flex flex-col">
                            <span className="font-medium text-foreground">{signer.name}</span>
                            <span className="text-muted-foreground">{signer.role}</span>
                          </div>
                        </div>
                        <div className="flex flex-col items-end">
                          <Badge
                            size="sm"
                            variant={signer.status === "signed" ? "success" : "warning"}
                          >
                            {signer.status === "signed" ? "Signed" : "Pending"}
                          </Badge>
                          {signer.signedAt && (
                            <span className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                              {signer.signedAt}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="mt-4 flex flex-col gap-1 rounded-lg border bg-background/80 p-2.5 text-xs">
                    <div className="flex items-center gap-1.5 font-medium text-foreground">
                      <ShieldCheckIcon className="size-3.5 text-success" />
                      <span>SHA-256 Document Digest</span>
                    </div>
                    <span className="break-all font-mono text-[11px] text-muted-foreground">
                      {selectedEnvelope.sha256}
                    </span>
                  </div>

                  <InkStamp
                    caption="SHA-256 VERIFIED"
                    className="absolute right-4 bottom-4 z-10"
                    label="EXECUTED"
                    rotate={-10}
                    stampKey={activeStampKey}
                    tone="emerald"
                  />
                </StampSurface>

                <SignaturePad
                  key={selectedEnvelope.id}
                  label={`Live capture for ${selectedEnvelope.activeSignerRole}`}
                  onClear={() => handleClearSignature(selectedEnvelope)}
                  onSign={(_png, signedAt) => handleSignEnvelope(selectedEnvelope, signedAt)}
                  signer={selectedEnvelope.activeSignerName}
                />
              </div>
            )}
          </CardPanel>
        </Card>

        <Card className="xl:col-span-4">
          <CardHeader className="border-b">
            <CardTitle>Certificate & Brochure Upload</CardTitle>
            <CardDescription>
              Drop CP12, EICR, EPC certificates, floorplans or brochures directly into the encrypted
              property vault.
            </CardDescription>
          </CardHeader>
          <CardPanel className="flex flex-col gap-4">
            <UploadTray
              accept=".pdf,.png,.jpg,.jpeg,.docx"
              className="max-w-none"
              hint="PDF, JPEG, PNG or DOCX up to 30 MB"
              initialFiles={INITIAL_VAULT_UPLOADS}
              onFiles={notifyUploadComplete}
            />
            <div className="rounded-xl border bg-muted/30 p-3 text-xs">
              <p className="font-medium text-foreground">Automatic Vault Governance</p>
              <p className="mt-1 text-muted-foreground">
                Uploaded compliance certificates trigger expiry extraction and revocable
                time-limited portal links for landlords and tenants.
              </p>
            </div>
          </CardPanel>
        </Card>
      </div>
    </div>
  )
}

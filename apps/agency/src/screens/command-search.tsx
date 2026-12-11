import { Building2Icon, SearchIcon } from "lucide-react"
import type React from "react"
import { useEffect, useState } from "react"
import { Dialog, DialogPopup } from "@proply/ui/components/dialog"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@proply/ui/components/input-group"
import { Kbd } from "@proply/ui/components/kbd"
import { StatusPill } from "@proply/ui/components/status-dot"
import { formatPropertyPrice, PROPERTY_STATUS_META, type PropertyRecord } from "../data/properties"

export interface CommandSearchProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  properties: PropertyRecord[]
  onSelectProperty: (property: PropertyRecord) => void
}

export function CommandSearch({
  open,
  onOpenChange,
  properties,
  onSelectProperty,
}: CommandSearchProps): React.ReactElement {
  const [query, setQuery] = useState("")

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        onOpenChange(!open)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [onOpenChange, open])

  const normalized = query.trim().toLowerCase()
  const matches = properties
    .filter((property) => {
      if (!normalized) return property.archivedAt === null
      const haystack =
        `${property.displayAddress} ${property.postcode} ${property.reference} ${property.ownerName}`.toLowerCase()
      return haystack.includes(normalized)
    })
    .slice(0, 8)

  return (
    <Dialog
      onOpenChange={(nextOpen) => {
        onOpenChange(nextOpen)
        if (!nextOpen) setQuery("")
      }}
      open={open}
    >
      <DialogPopup className="max-w-xl p-0" showCloseButton={false}>
        <div className="border-b p-3">
          <InputGroup className="border-0 bg-transparent shadow-none before:hidden has-[input:focus-visible]:ring-0">
            <InputGroupAddon align="inline-start">
              <SearchIcon className="size-4 text-muted-foreground" />
            </InputGroupAddon>
            <InputGroupInput
              autoFocus
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Jump to property by address, postcode, reference, or owner..."
              value={query}
            />
            <InputGroupAddon align="inline-end">
              <Kbd>ESC</Kbd>
            </InputGroupAddon>
          </InputGroup>
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {matches.length === 0 ? (
            <div className="py-10 text-center text-muted-foreground text-sm">
              No matching properties found.
            </div>
          ) : (
            <div className="flex flex-col gap-0.5">
              <div className="px-2.5 py-1.5 font-medium text-muted-foreground text-[11px] uppercase tracking-wider">
                Properties
              </div>
              {matches.map((property) => {
                const statusMeta = PROPERTY_STATUS_META[property.status]
                return (
                  <button
                    className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-left outline-none transition-colors hover:bg-accent focus-visible:bg-accent"
                    key={property.id}
                    onClick={() => {
                      onSelectProperty(property)
                      onOpenChange(false)
                      setQuery("")
                    }}
                    type="button"
                  >
                    <Building2Icon className="size-4 shrink-0 text-muted-foreground" />
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-medium text-sm">
                        {property.displayAddress}
                      </span>
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-muted-foreground text-xs">
                        <span className="font-mono text-[11px]">{property.postcode}</span>
                        <span className="font-mono text-[11px]">{property.reference}</span>
                        <span className="tabular-nums">{formatPropertyPrice(property)}</span>
                      </span>
                    </div>
                    <StatusPill label={statusMeta.label} tone={statusMeta.tone} />
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </DialogPopup>
    </Dialog>
  )
}

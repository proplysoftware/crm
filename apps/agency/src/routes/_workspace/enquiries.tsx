import { createFileRoute, useNavigate } from "@tanstack/react-router"

import { EnquiryCentre } from "@proply/ui/components/enquiry-centre"
import { toastManager } from "@proply/ui/components/toast"

import {
  ENQUIRIES,
  ENQUIRY_ASSIGNEES,
  ENQUIRY_BRANCHES,
  ENQUIRY_PEOPLE,
  ENQUIRY_SOURCES,
} from "../../data/enquiries"

export const Route = createFileRoute("/_workspace/enquiries")({
  component: EnquiriesRoute,
})

function EnquiriesRoute() {
  const navigate = useNavigate()
  return (
    <EnquiryCentre
      assignees={ENQUIRY_ASSIGNEES}
      branches={ENQUIRY_BRANCHES}
      className="h-full"
      enquiries={ENQUIRIES}
      onBookValuation={(enquiry, person) => {
        toastManager.add({
          title: "Book a valuation",
          description: `Pick a slot for ${person?.name ?? "this person"}${enquiry.property ? ` at ${enquiry.property.address}` : ""}.`,
          type: "info",
        })
        void navigate({ to: "/calendar" })
      }}
      people={ENQUIRY_PEOPLE}
      sources={ENQUIRY_SOURCES}
    />
  )
}

import { createFileRoute } from "@tanstack/react-router"
import { RenewalInstructions } from "@proply/ui/components/repair-renewal"
export const Route = createFileRoute("/company/")({
  component: () => (
    <div className="mx-auto max-w-xl px-4 py-10">
      <RenewalInstructions />
    </div>
  ),
})

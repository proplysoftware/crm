import { createFileRoute } from "@tanstack/react-router"

import { InstructionsListScreen } from "../../../screens/instructions/list-screen"
import { SectionPanel } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/instructions/")({
  component: InstructionsRoute,
})

function InstructionsRoute() {
  const navigate = Route.useNavigate()
  return (
    <>
      <SectionPanel />
      <InstructionsListScreen
        onOpenInstruction={(instructionId) =>
          void navigate({ to: "/instructions/$instructionId", params: { instructionId } })
        }
      />
    </>
  )
}

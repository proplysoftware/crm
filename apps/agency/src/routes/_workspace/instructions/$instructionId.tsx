import { createFileRoute } from "@tanstack/react-router"

import { InstructionDetailScreen } from "../../../screens/instructions/detail-screen"
import { SectionPanel } from "../../../screens/workspace"

export const Route = createFileRoute("/_workspace/instructions/$instructionId")({
  component: InstructionDetailRoute,
})

function InstructionDetailRoute() {
  const { instructionId } = Route.useParams()
  const navigate = Route.useNavigate()
  return (
    <>
      <SectionPanel />
      <InstructionDetailScreen
        instructionId={instructionId}
        key={instructionId}
        onBack={() => void navigate({ to: "/instructions" })}
      />
    </>
  )
}

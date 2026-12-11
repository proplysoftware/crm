import { createFileRoute } from "@tanstack/react-router"
import { RepairsScreen } from "../screens/repairs"
export const Route = createFileRoute("/landlord/approvals")({
  component: () => <RepairsScreen role="landlord" />,
})

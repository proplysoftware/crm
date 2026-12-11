import { createFileRoute } from "@tanstack/react-router"
import { RepairsScreen } from "../screens/repairs"
export const Route = createFileRoute("/tenant/repairs/")({
  component: () => <RepairsScreen role="tenant" />,
})

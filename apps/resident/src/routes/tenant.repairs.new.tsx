import { createFileRoute } from "@tanstack/react-router"
import { RepairsScreen } from "../screens/repairs"
export const Route = createFileRoute("/tenant/repairs/new")({
  component: () => <RepairsScreen role="tenant" />,
})

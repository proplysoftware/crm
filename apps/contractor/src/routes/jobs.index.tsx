import { createFileRoute } from "@tanstack/react-router"
import { RepairsScreen } from "../screens/repairs"
export const Route = createFileRoute("/jobs/")({
  component: () => <RepairsScreen role="contractor" />,
})

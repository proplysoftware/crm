import { createFileRoute } from "@tanstack/react-router"
import { ResidentDecantsScreen } from "../screens/decants"
export const Route = createFileRoute("/decants/")({ component: ResidentDecantsScreen })

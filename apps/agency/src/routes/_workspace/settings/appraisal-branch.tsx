import { createFileRoute } from "@tanstack/react-router"

import { BranchSettingsScreen } from "../../../screens/appraisal-settings/branch-settings"

export const Route = createFileRoute("/_workspace/settings/appraisal-branch")({
  component: BranchSettingsScreen,
})

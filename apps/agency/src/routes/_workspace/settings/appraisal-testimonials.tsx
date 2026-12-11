import { createFileRoute } from "@tanstack/react-router"

import { TestimonialsScreen } from "../../../screens/appraisal-settings/testimonials"

export const Route = createFileRoute("/_workspace/settings/appraisal-testimonials")({
  component: TestimonialsScreen,
})

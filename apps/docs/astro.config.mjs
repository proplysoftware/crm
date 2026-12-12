import starlight from "@astrojs/starlight"
import { defineConfig } from "astro/config"

export default defineConfig({
  integrations: [
    starlight({
      title: "Proply Docs",
      sidebar: [
        {
          label: "Overview",
          items: [{ label: "Introduction", slug: "index" }],
        },
        {
          label: "Integrations",
          items: [
            { label: "Rent reviews", slug: "integrations/rent-reviews" },
            { label: "Market data", slug: "integrations/market-data" },
            { label: "Identity providers", slug: "integrations/identity-providers" },
          ],
        },
      ],
    }),
  ],
})

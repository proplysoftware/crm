import tailwindcss from "@tailwindcss/vite"
import { tanstackRouter } from "@tanstack/router-plugin/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"

import { THEME_BOOT_SCRIPT } from "@proply/ui/lib/theme"

const themeBoot: Plugin = {
  name: "proply-theme-boot",
  transformIndexHtml: () => [
    { tag: "script", children: THEME_BOOT_SCRIPT, injectTo: "head-prepend" },
  ],
}

export default defineConfig({
  envDir: "../..",
  plugins: [
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    themeBoot,
  ],
})

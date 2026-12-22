import type { Config } from "@react-router/dev/config"

export default {
  ssr: false,
  basename: process.env.GITHUB_ACTIONS
    ? "/krillion_stats_site"
    : "/",
} satisfies Config

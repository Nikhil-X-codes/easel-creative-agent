import type { NextConfig } from "next";

const config: NextConfig = {
  // The database driver ships a native binary, so load it from node_modules instead of bundling it.
  serverExternalPackages: ["@libsql/client", "libsql"],
  turbopack: { root: __dirname },
  // Next.js would otherwise write an AGENTS.md file into the repository.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;

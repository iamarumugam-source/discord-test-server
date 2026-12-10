import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const root = fileURLToPath(new URL(".", import.meta.url));

export default {
  outputFileTracingRoot: root,
} satisfies NextConfig;

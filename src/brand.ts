import type { CmsConfig } from "./config";

export function brandOf(config: CmsConfig) {
  return {
    logo: config.brand?.logo,
    accent: config.brand?.accent ?? "#2f6fdb",
    accentText: config.brand?.accentText ?? "#ffffff",
    dark: config.brand?.dark ?? "#16181b",
  };
}

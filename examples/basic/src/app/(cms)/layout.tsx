import type { Metadata } from "next";
import "easy-cms/styles.css";

export const metadata: Metadata = { title: "Admin", robots: { index: false } };

export default function CmsLayout({ children }: { children: React.ReactNode }) {
  return children;
}

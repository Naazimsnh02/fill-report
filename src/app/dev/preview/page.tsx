import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { buildMockReport, type MockReport } from "./mock";
import { PreviewClient } from "./PreviewClient";

export const metadata: Metadata = {
  title: "Report preview",
  robots: { index: false, follow: false },
};

const FIXTURE = path.join(process.cwd(), "tests", "fixtures", "report-sample.json");

/** Real fixture when present (synchronous read, prerender-safe), otherwise the typed mock. */
function loadReport(): { report: MockReport; source: "fixture" | "mock" } {
  if (existsSync(FIXTURE)) {
    return { report: JSON.parse(readFileSync(FIXTURE, "utf-8")) as MockReport, source: "fixture" };
  }
  return { report: buildMockReport(), source: "mock" };
}

/** UI development harness with mock data: never served in production builds. */
export default function PreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  const { report, source } = loadReport();
  return <PreviewClient report={report} source={source} />;
}

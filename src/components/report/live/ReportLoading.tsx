"use client";

import { ReportView } from "@/components/report/ReportView";

const noop = () => {};

/** Server-rendered fallback while the route resolves: the report shell with skeletons. */
export function ReportLoading() {
  return <ReportView payload={null} rows={[]} status="loading-swaps" progress={{ done: 0, total: 0 }} batchErrors={0} onRetry={noop} />;
}

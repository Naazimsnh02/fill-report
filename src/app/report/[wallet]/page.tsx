import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { isSolanaAddress, shortAddr } from "@/lib/core/address";
import { ReportClient } from "@/components/report/live/ReportClient";
import { ReportLoading } from "@/components/report/live/ReportLoading";

export async function generateMetadata({ params }: PageProps<"/report/[wallet]">): Promise<Metadata> {
  const { wallet } = await params;
  return { title: isSolanaAddress(wallet) ? `Report for ${shortAddr(wallet)}` : "Report" };
}

async function Resolved({ params, searchParams }: PageProps<"/report/[wallet]">) {
  const { wallet } = await params;
  const sp = await searchParams;
  if (!isSolanaAddress(wallet)) notFound();
  const days = sp.days === "30" ? 30 : 7;
  const snapshot = sp.snapshot === "1";
  return <ReportClient key={`${wallet}:${days}:${snapshot}`} wallet={wallet} days={days} snapshot={snapshot} />;
}

export default function ReportPage(props: PageProps<"/report/[wallet]">) {
  return (
    <Suspense fallback={<ReportLoading />}>
      <Resolved {...props} />
    </Suspense>
  );
}

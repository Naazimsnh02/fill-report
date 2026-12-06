import type { Metadata } from "next";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { cacheLife } from "next/cache";
import Link from "next/link";
import { marked } from "marked";
import { Logo } from "@/components/brand/Logo";
import { CoinGeckoAttribution } from "@/components/brand/CoinGeckoAttribution";
import { CalibrationPanel } from "@/components/methodology/CalibrationPanel";

export const metadata: Metadata = {
  title: "Methodology",
  description: "Exactly how Fill Report measures price impact, sandwiches, fees and tips, and where the method stops being reliable.",
};

/** METHODOLOGY.md is the single source of truth: the same file judges read on GitHub. */
async function methodologyHtml() {
  "use cache";
  cacheLife("max");
  const md = await readFile(path.join(process.cwd(), "METHODOLOGY.md"), "utf8");
  return marked.parse(md, { gfm: true, async: false }) as string;
}

export default async function MethodologyPage() {
  const html = await methodologyHtml();
  return (
    <div className="mx-auto w-full max-w-5xl flex-1 px-5 py-8">
      <header className="mb-10 flex items-center justify-between">
        <Logo />
        <Link href="/" className="text-[13px] text-muted hover:text-fg">Analyse a wallet</Link>
      </header>
      <CalibrationPanel />
      <article className="prose-fr max-w-3xl" dangerouslySetInnerHTML={{ __html: html }} />
      <footer className="mt-12 border-t border-line pt-6">
        <CoinGeckoAttribution />
      </footer>
    </div>
  );
}

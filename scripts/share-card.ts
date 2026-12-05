/**
 * Create a SAMPLE share card for any wallet (for the README and demo), without Sign-In With Solana.
 * The card is marked "Sample card · not created by the wallet's owner"; the in-app share button
 * still requires the owner to sign in. The link only verifies on a deployment that uses the same
 * SESSION_SECRET as the .env this runs with.
 *
 *   node --conditions=react-server --env-file=.env --import tsx scripts/share-card.ts <wallet> [days=30]
 */
import { buildShareCard, signShareCard } from "@/lib/server/share";

async function main() {
  const [wallet, d] = process.argv.slice(2);
  if (!wallet) throw new Error("usage: share-card.ts <wallet> [days]");
  const days = Number(d ?? 30);
  const toSec = Math.floor(Date.now() / 1000) - 5;
  const card = await buildShareCard(wallet, toSec - days * 86_400, toSec, { verifiedOwner: false });
  console.log(`/s/${signShareCard(card)}`);
  console.error(`total $${card.totalUsd.toFixed(2)} over ${card.swapsAnalysed} swaps`);
}

main().catch((e) => {
  console.error("failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});

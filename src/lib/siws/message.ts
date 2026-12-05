/**
 * Sign-In With Solana message format (isomorphic: used by the browser to
 * build the fallback message and by the server to parse what was signed).
 *
 * Mirrors the text produced by wallets implementing `solana:signIn`
 * (Phantom, and `createSignInMessageText` in @solana/wallet-standard-util),
 * which follows EIP-4361 / CAIP-122:
 *
 *   ${domain} wants you to sign in with your Solana account:
 *   ${address}
 *
 *   ${statement}
 *
 *   URI: ${uri}
 *   Version: ${version}
 *   Chain ID: ${chainId}
 *   Nonce: ${nonce}
 *   Issued At: ${issuedAt}
 *   Expiration Time: ${expirationTime}
 *   Not Before: ${notBefore}
 *   Request ID: ${requestId}
 *   Resources:
 *   - ${resource}
 */
export interface SiwsFields {
  domain: string;
  address: string;
  statement?: string;
  uri?: string;
  version?: string;
  chainId?: string;
  nonce?: string;
  issuedAt?: string;
  expirationTime?: string;
  notBefore?: string;
  requestId?: string;
  resources?: string[];
}

const HEADER_SUFFIX = " wants you to sign in with your Solana account:";

const FIELD_LABELS: Array<[keyof SiwsFields, string]> = [
  ["uri", "URI"],
  ["version", "Version"],
  ["chainId", "Chain ID"],
  ["nonce", "Nonce"],
  ["issuedAt", "Issued At"],
  ["expirationTime", "Expiration Time"],
  ["notBefore", "Not Before"],
  ["requestId", "Request ID"],
];

export function buildSiwsMessage(f: SiwsFields): string {
  let msg = `${f.domain}${HEADER_SUFFIX}\n${f.address}`;
  if (f.statement) msg += `\n\n${f.statement}`;
  const lines: string[] = [];
  for (const [key, label] of FIELD_LABELS) {
    const v = f[key];
    if (typeof v === "string" && v) lines.push(`${label}: ${v}`);
  }
  if (f.resources?.length) {
    lines.push("Resources:");
    for (const r of f.resources) lines.push(`- ${r}`);
  }
  if (lines.length) msg += `\n\n${lines.join("\n")}`;
  return msg;
}

/** Parse a SIWS message. Returns null if the text is not a well-formed SIWS message. */
export function parseSiwsMessage(text: string): SiwsFields | null {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const header = lines[0] ?? "";
  if (!header.endsWith(HEADER_SUFFIX)) return null;
  const domain = header.slice(0, -HEADER_SUFFIX.length);
  const address = lines[1] ?? "";
  if (!domain || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) return null;

  const out: SiwsFields = { domain, address };
  let i = 2;
  // Optional statement block: blank line, statement line(s), then blank line before fields.
  const isFieldLine = (l: string) => FIELD_LABELS.some(([, label]) => l.startsWith(`${label}: `)) || l === "Resources:";
  if (lines[i] === "" && lines[i + 1] !== undefined && !isFieldLine(lines[i + 1])) {
    i++;
    const stmt: string[] = [];
    while (i < lines.length && lines[i] !== "") stmt.push(lines[i++]);
    out.statement = stmt.join("\n");
  }
  if (lines[i] === "") i++;

  const seen = new Set<string>();
  for (; i < lines.length; i++) {
    const l = lines[i];
    if (l === "") continue;
    if (l === "Resources:") {
      out.resources = [];
      while (i + 1 < lines.length && lines[i + 1].startsWith("- ")) out.resources.push(lines[++i].slice(2));
      continue;
    }
    const entry = FIELD_LABELS.find(([, label]) => l.startsWith(`${label}: `));
    if (!entry) return null;
    const [key, label] = entry;
    if (seen.has(key)) return null; // duplicate fields are ambiguous: reject
    seen.add(key);
    (out as unknown as Record<string, string>)[key] = l.slice(label.length + 2);
  }
  return out;
}

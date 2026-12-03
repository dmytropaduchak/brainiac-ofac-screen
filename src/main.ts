import * as core from "@actions/core";
import * as https from "https";
import { URL } from "url";

type Json = Record<string, unknown> | null;

type BrainiacResponse = {
  status: number;
  headers: NodeJS.Dict<string | string[] | undefined>;
  json: Json;
  text: string;
};

function requestJson(method: string, urlStr: string, opts: { headers?: Record<string, string>; body?: unknown } = {}): Promise<BrainiacResponse> {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const data = opts.body == null ? null : Buffer.from(JSON.stringify(opts.body));
    const req = https.request(
      {
        protocol: u.protocol,
        hostname: u.hostname,
        path: `${u.pathname}${u.search}`,
        method,
        headers: {
          accept: "application/json",
          "user-agent": "brainiac-github-action",
          ...(data ? { "content-type": "application/json", "content-length": String(data.length) } : {}),
          ...(opts.headers || {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json: Json = null;
          try {
            json = text ? (JSON.parse(text) as Json) : null;
          } catch {
            json = { raw: text };
          }
          resolve({ status: res.statusCode || 0, headers: res.headers, json, text });
        });
      },
    );
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

function quotaOrPayMessage(status: number, json: Json, text: string): string[] {
  const blob = `${json ? JSON.stringify(json) : ""} ${text || ""}`.toLowerCase();
  const looksQuota = /quota|credit|free plan|rate limit|too many requests|monthly/.test(blob) || status === 429;
  const lines: string[] = [];
  if (status === 402) {
    lines.push("BRAINIAC returned HTTP 402 (payment required / pay as you go).");
    lines.push("Connect x402 pay-as-you-go: https://www.brainiac.software/how-it-works");
    lines.push("Or register/log in for Free/Pro self-serve: https://www.brainiac.software/pricing");
  } else if (looksQuota) {
    lines.push("BRAINIAC Free/plan quota looks exhausted (or rate-limited).");
    lines.push("Self-serve upgrade/login: https://www.brainiac.software/pricing");
    lines.push("Or pay per call with x402: https://www.brainiac.software/how-it-works");
  }
  return lines;
}

async function brainiacPost(path: string, body: unknown, apiKey: string): Promise<BrainiacResponse> {
  const base = (core.getInput("api-base") || "https://www.brainiac.software").replace(/\/$/, "");
  const headers: Record<string, string> = {};
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;
  return requestJson("POST", `${base}${path}`, { headers, body });
}

const NAME = "BRAINIAC OFAC Screen";
const DOCS = "https://www.brainiac.software/api/exclusion/screen";
const MARKER = "<!-- brainiac-ofac-screen -->";

function isHit(json: Json): boolean {
  if (!json || typeof json !== "object") return false;
  const o = json as Record<string, unknown>;
  if (o.matched === true || o.hit === true) return true;
  if (typeof o.status === "string" && /match|hit|listed|sanction/i.test(o.status)) return true;
  if (Array.isArray(o.candidates) && o.candidates.length) return true;
  if (Array.isArray(o.matches) && o.matches.length) return true;
  return false;
}

async function run(): Promise<void> {
  const apiKey = core.getInput("api-key") || process.env.BRAINIAC_API_KEY || "";
  const legalName = core.getInput("legal-name");
  const failOnHit = (core.getInput("fail-on-hit") || "true").toLowerCase() === "true";
  if (!legalName) {
    core.setFailed("legal-name is required");
    return;
  }
  const res = await brainiacPost("/api/v1/exclusion/screen", { legalName }, apiKey);
  core.setOutput("status", String(res.status));
  const hit = isHit(res.json);
  core.setOutput("hit", String(hit));
  const pay = quotaOrPayMessage(res.status, res.json, res.text);
  if (pay.length) {
    for (const line of pay) core.warning(line);
    await core.summary.addRaw(["## BRAINIAC OFAC Screen", "", ...pay.map((l) => `- ${l}`)].join("\n"), true).write();
    core.setFailed(`brainiac-ofac-screen: HTTP ${res.status}`);
    return;
  }
  if (res.status < 200 || res.status >= 300) {
    core.setFailed(`BRAINIAC error HTTP ${res.status}: ${res.text.slice(0, 500)}`);
    return;
  }
  await core.summary
    .addRaw(
      [
        MARKER,
        `# ${NAME}`,
        "",
        `legalName: **${legalName}**`,
        `hit: **${hit}**`,
        "",
        "```json",
        JSON.stringify(res.json, null, 2).slice(0, 4000),
        "```",
        "",
        `Docs: ${DOCS}`,
      ].join("\n"),
      true,
    )
    .write();
  if (hit) {
    core.warning(`OFAC screening hit for ${legalName}`);
    if (failOnHit) core.setFailed("brainiac-ofac-screen: OFAC hit");
  } else {
    core.info("No OFAC hit.");
  }
}

run().catch((err) => core.setFailed(err instanceof Error ? err.message : String(err)));


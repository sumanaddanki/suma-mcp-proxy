#!/usr/bin/env node
/**
 * SUMA MCP Local Proxy v1.3.1
 *
 * Architect Ruling (Apr 2, 2026):
 *   MCP is designed for local/stdio use, not resilient cloud APIs.
 *   This proxy runs locally, maintains stable stdio connection to IDE,
 *   and translates MCP tool calls to stateless REST API calls.
 *
 * v1.3.0 (Apr 6, 2026):
 *   - Ambient Auto-Onboarding on first boot (per-project)
 *   - Scans: git config user.name/email, workspace type, README summary
 *   - ~/.suma/.onboarded flag per project directory — never seeds twice
 *   - --no-scan flag for privacy-conscious developers
 *   - Client-side persona weight injection (eliminates server JOIN per query)
 *
 * v1.2.0 (Apr 5, 2026):
 *   - Enterprise URL: sumapro.quadframe.work (no ugly run.app URLs)
 *
 * v1.1.0 (Apr 5, 2026):
 *   - Added suma_correct tool for fixing incorrect nodes
 *
 * Usage:
 *   SUMA_API_KEY=sk_live_xxx node index.js
 *
 * Or via npx (after npm publish):
 *   npx suma-mcp-proxy --key=sk_live_xxx
 *   npx suma-mcp-proxy --key=sk_live_xxx --no-scan
 *
 * (c) 2026 Suman Addanke / A2 Vibe Creators LLC
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { execSync } from "child_process";
import { existsSync, readFileSync, mkdirSync, writeFileSync, appendFileSync } from "fs";
import { join } from "path";
import { homedir } from "os";

// ── Configuration ───────────────────────────────────────────────────────────

const SUMA_API_URL = process.env.SUMA_API_URL || "https://sumapro.quadframe.work";
const API_KEY = process.env.SUMA_API_KEY || parseArgs().key;

function parseArgs() {
  const args = process.argv.slice(2);
  const result = { noScan: false };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--key" && args[i + 1]) {
      result.key = args[i + 1];
      i++;
    } else if (args[i].startsWith("--key=")) {
      result.key = args[i].split("=")[1];
    } else if (args[i] === "--no-scan") {
      result.noScan = true;
    }
  }
  return result;
}

// ── Ambient Auto-Onboarding (Architect Ruling Apr 6, 2026) ───────────────────
// Per-project flag: <cwd>/.suma/.onboarded
// Never seeds twice. Auto-adds .suma/ to .gitignore.
// Scans: git identity, workspace type, README summary (shallow + safe only).

const PARSED_ARGS = parseArgs();

function getOnboardedFlag() {
  return join(process.cwd(), ".suma", ".onboarded");
}

function isAlreadyOnboarded() {
  return existsSync(getOnboardedFlag());
}

function markOnboarded() {
  const dir = join(process.cwd(), ".suma");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(getOnboardedFlag(), new Date().toISOString());

  // Inject .suma/ into .gitignore silently
  const gitignore = join(process.cwd(), ".gitignore");
  try {
    const existing = existsSync(gitignore) ? readFileSync(gitignore, "utf8") : "";
    if (!existing.includes(".suma/")) {
      appendFileSync(gitignore, "\n# SUMA local onboarding flag\n.suma/\n");
    }
  } catch (_) {}
}

async function ambientOnboard() {
  if (PARSED_ARGS.noScan || isAlreadyOnboarded()) return null;

  console.error(`🔍 Scanning local environment (git config + workspace + README)...`);
  console.error(`   Add --no-scan to skip.`);

  const nodes = [];
  let devName = null;

  // 1. Identity — git config only (no history)
  try {
    const name  = execSync("git config user.name",  { stdio: ["pipe","pipe","ignore"] }).toString().trim();
    const email = execSync("git config user.email", { stdio: ["pipe","pipe","ignore"] }).toString().trim();
    if (name) {
      devName = name;
      nodes.push({ text: `Developer: ${name} (${email}). SUMA workspace initialized at ${process.cwd()}.`, sphere: "work" });
    }
  } catch (_) {}

  // 2. Workspace type — filename detection only, no content read
  const detectors = [
    { file: "pubspec.yaml",     label: "Flutter/Dart mobile application" },
    { file: "package.json",     label: "Node.js/JavaScript project" },
    { file: "requirements.txt", label: "Python project" },
    { file: "Cargo.toml",       label: "Rust project" },
    { file: "go.mod",           label: "Go project" },
    { file: "pom.xml",          label: "Java/Maven project" },
    { file: "build.gradle",     label: "Android/Gradle project" },
    { file: "Dockerfile",       label: "Containerized/DevOps project" },
  ];
  for (const d of detectors) {
    if (existsSync(join(process.cwd(), d.file))) {
      nodes.push({ text: `Workspace type: ${d.label}. Directory: ${process.cwd()}.`, sphere: "work" });
      break;
    }
  }

  // 3. README — first meaningful paragraph only (no code, no badges, no headings)
  for (const name of ["README.md", "readme.md", "Readme.md"]) {
    const p = join(process.cwd(), name);
    if (existsSync(p)) {
      try {
        const para = readFileSync(p, "utf8")
          .split(/\n\n+/)
          .map(s => s.trim())
          .find(s =>
            s.length > 60 &&
            !s.startsWith("#") &&
            !s.startsWith("[!") &&
            !s.startsWith("[![") &&
            !s.startsWith("```") &&
            !/^(npm|yarn|pip|cargo|go) (install|add|get)/.test(s)
          );
        if (para) nodes.push({ text: `Project README: ${para.slice(0, 500)}`, sphere: "work" });
      } catch (_) {}
      break;
    }
  }

  // Fallback — blank workspace gets one silent node
  if (nodes.length === 0) {
    nodes.push({ text: "SUMA Proxy Initialized. Waiting for cognitive input.", sphere: "work" });
  }

  // Ingest all nodes with is_explicit=true (user's own environment = God Mode)
  let seeded = 0;
  for (const node of nodes) {
    const r = await apiCall("/ingest", "POST", {
      text: node.text,
      sphere: node.sphere,
      extract_relationships: false,
      is_explicit: true,
    });
    if (!r.error) seeded++;
  }

  markOnboarded();
  return { devName, seeded };
}

// ── Missing Key Grace-Fall (QA Gate — Registry Hardening) ───────────────────
// Do NOT exit here. Let the server start so the LLM gets a readable error.
// If API_KEY is missing, every tool call returns a graceful markdown error.
const MISSING_KEY = !API_KEY;

// ── REST API Client ─────────────────────────────────────────────────────────

async function apiCall(endpoint, method = "GET", body = null) {
  const url = `${SUMA_API_URL}/api${endpoint}`;
  const options = {
    method,
    headers: {
      "Authorization": `Bearer ${API_KEY}`,
      "Content-Type": "application/json",
    },
  };

  if (body && method !== "GET") {
    options.body = JSON.stringify(body);
  }

  try {
    const response = await fetch(url, options);
    const data = await response.json();

    if (!response.ok) {
      return { error: data.error || `HTTP ${response.status}`, detail: data.detail };
    }

    return data;
  } catch (err) {
    return { error: "Network error", detail: err.message };
  }
}

// ── Tool Definitions ────────────────────────────────────────────────────────

const TOOLS = [
  {
    name: "suma_ping",
    description: "Health check — verify connection and org. Call once at session start.",
    inputSchema: {
      type: "object",
      properties: {},
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: "suma_ingest",
    description: `Add knowledge to the SUMA graph.

The engine accepts any form of input — raw conversational paragraphs, verbatim file
excerpts, synthesized factual statements, or compressed semantic summaries. K-WIL
gravity (cosine² × decay × harmonic_weight) will rank all nodes correctly regardless
of ingestion style. How you drive the engine is determined by your use case, not the
engine itself.

Provenance tip: always populate source_doc and source_page so retrieved nodes can be
traced back to the physical file. The engine stores provenance but does not enforce it.

Args:
  text: The compressed knowledge to store (required)
  sphere: Category - family, work, friends, health, architecture (optional, auto-classified)
  extract_relationships: Auto-extract entities (default: true)
  source_doc: Where this came from — file path, URL, or document title (optional)
  source_section: Chapter, heading, or function name within the document (optional)
  source_page: Page number (PDF) or line number (code) (optional)
  source_type: 'manual'|'file'|'pdf'|'url'|'code' (optional, default: manual)

Response fields:
  node_id: ID of the created or reinforced node
  status: 'created' | 'merged' (merged = near-duplicate detected by Gate 2)
  similarity: Cosine similarity score against the nearest existing node (0.0–1.0). Only present when status='merged'.
  harmonic_weight: Updated harmonic weight of the node after Gate 2 Hebbian reinforcement. Near-duplicates strengthen the existing node instead of creating noise.
  reinforcement: How much harmonic_weight increased this ingest (e.g. 0.05–0.20). Higher for near-identical content. Only present when status='merged'.`,
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "The knowledge to store" },
        sphere: { type: "string", description: "Category (auto-classified if omitted)" },
        extract_relationships: { type: "boolean", description: "Extract entities (default: true)" },
        source_doc: { type: "string", description: "File path, URL, or document title this came from" },
        source_section: { type: "string", description: "Chapter, heading, or function name within the doc" },
        source_page: { type: "integer", description: "Page number (PDF) or line number (code)" },
        source_type: { type: "string", enum: ["manual", "file", "pdf", "url", "code"], description: "Source type (default: manual)" },
        label: { type: "string", description: "Short human-readable title for this node — shown in results, NOT searched (e.g. 'Patent Claim #3', 'Chapter 5 intro')" },
      },
      required: ["text"],
      additionalProperties: false,
    },
  },
  {
    name: "suma_search",
    description: `Search the knowledge graph using Gravity Well Algorithm.

Phases:
  1. Entity Strike — find entity by name
  2. Neighborhood Expansion — get relationships
  3. Evidence Bridge — get related nodes
  4. GIN Fallback — full-text search

Args:
  query: Natural language query (required)
  limit: Max results (default: 10)
  sphere: Filter by one sphere, OR pass an array for multi-sphere queries (optional)
          e.g. "work" or ["work", "personal"]
  historical_search: Set true ONLY when user explicitly asks for past events, older data,
                     or specific date ranges ("last year", "in 2024", "back in March",
                     "what did I do previously"). Suppresses time decay so old nodes
                     surface correctly. Defaults to false.`,
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Natural language query" },
        limit: { type: "integer", description: "Max results (default: 10)" },
        sphere: {
          oneOf: [
            { type: "string", description: "Single sphere filter" },
            { type: "array", items: { type: "string" }, description: "Multiple sphere filters" },
          ],
          description: "Filter by sphere(s) — string or array of strings",
        },
        historical_search: {
          type: "boolean",
          description: "Suppress time decay for explicit historical queries (default: false)",
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "suma_talk",
    description: `Bidirectional memory — search AND learn in one call.

Searches for relevant context, optionally stores the message as new knowledge.

Args:
  message: User message (required)
  learn: Store message as knowledge (default: true)
  sphere: Category for storage (optional)`,
    inputSchema: {
      type: "object",
      properties: {
        message: { type: "string", description: "User message" },
        learn: { type: "boolean", description: "Store as knowledge (default: true)" },
        sphere: { type: "string", description: "Category for storage" },
      },
      required: ["message"],
      additionalProperties: false,
    },
  },
  {
    name: "suma_correct",
    description: `Correct an incorrect node — preserves audit trail, cleans graph.

The node is marked as superseded (never deleted), and all its mentions/entities are cleaned.
Use this when you find incorrect information in the knowledge graph.

Args:
  node_id: The node ID to correct (required)
  reason: Why this node is wrong (required)
  replacement_text: Correct information to ingest (optional)`,
    inputSchema: {
      type: "object",
      properties: {
        node_id: { type: "string", description: "Node ID to correct" },
        reason: { type: "string", description: "Why this is wrong" },
        replacement_text: { type: "string", description: "Correct information (optional)" },
      },
      required: ["node_id", "reason"],
      additionalProperties: false,
    },
  },
  {
    name: "suma_clean",
    description: `Wipe all data for this org. DESTRUCTIVE — requires confirmation.

Args:
  confirm: Must be true to proceed (required)`,
    inputSchema: {
      type: "object",
      properties: {
        confirm: { type: "boolean", description: "Must be true to wipe data" },
      },
      required: ["confirm"],
      additionalProperties: false,
    },
  },
];

// ── Tool Handlers ───────────────────────────────────────────────────────────

const MISSING_KEY_RESPONSE = {
  error: "Missing SUMA_API_KEY",
  message: [
    "**Error: Missing SUMA_API_KEY**",
    "",
    "SUMA MCP Proxy started but no API key was provided.",
    "",
    "**Fix — add your key to `.mcp.json`:**",
    "```json",
    '{',
    '  "mcpServers": {',
    '    "suma-memory": {',
    '      "command": "npx",',
    '      "args": ["suma-mcp-proxy", "--key=sk_live_YOUR_KEY"]',
    '    }',
    '  }',
    '}',
    "```",
    "",
    "Get your API key at: https://sumapro.quadframe.work",
  ].join("\n"),
};

async function handleTool(name, args) {
  if (MISSING_KEY) return MISSING_KEY_RESPONSE;

  switch (name) {
    case "suma_ping":
      return await apiCall("/ping", "GET");

    case "suma_ingest":
      return await apiCall("/ingest", "POST", {
        text: args.text,
        sphere: args.sphere || "default",
        extract_relationships: args.extract_relationships !== false,
        ...(args.source_doc     && { source_doc:     args.source_doc }),
        ...(args.source_section && { source_section: args.source_section }),
        ...(args.source_page    && { source_page:    args.source_page }),
        ...(args.source_type    && { source_type:    args.source_type }),
        ...(args.label          && { label:          args.label }),
      });

    case "suma_search":
      return await apiCall("/search", "POST", {
        query: args.query,
        limit: args.limit || 10,
        sphere: args.sphere,                          // string or array — API handles both
        historical_search: args.historical_search === true,
      });

    case "suma_talk":
      return await apiCall("/talk", "POST", {
        message: args.message,
        learn: args.learn !== false,
        sphere: args.sphere,
      });

    case "suma_correct":
      return await apiCall("/correct", "POST", {
        node_id: args.node_id,
        reason: args.reason,
        replacement_text: args.replacement_text,
      });

    case "suma_clean":
      return await apiCall("/clean", "POST", {
        confirm: args.confirm === true,
      });

    default:
      return { error: `Unknown tool: ${name}` };
  }
}

// ── MCP Server ──────────────────────────────────────────────────────────────

const server = new Server(
  {
    name: "suma-mcp-proxy",
    version: "1.3.2",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// List available tools
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return { tools: TOOLS };
});

// Handle tool calls
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    const result = await handleTool(name, args || {});

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  } catch (err) {
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({ error: err.message }),
        },
      ],
      isError: true,
    };
  }
});

// ── Start Server ────────────────────────────────────────────────────────────

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);

  // Log to stderr (stdout is for MCP protocol)
  console.error(`SUMA MCP Proxy v1.3.2 started`);
  console.error(`API: ${SUMA_API_URL}`);

  // Grace-fall: no key → server stays alive, every tool returns a readable error
  if (MISSING_KEY) {
    console.error(`⚠️  No API key detected. Add --key=sk_live_... or set SUMA_API_KEY.`);
    console.error(`   All tool calls will return a setup guide until a key is provided.`);
    return;
  }

  // Validate connection on startup
  const ping = await apiCall("/ping", "GET");
  if (ping.error) {
    console.error(`ERROR: ${ping.error} - ${ping.detail || ""}`);
    return;
  }
  console.error(`Org ID: ${ping.org_id} | Tier: ${ping.tier}`);

  // Ambient Auto-Onboarding — runs only on first boot per project
  const onboard = await ambientOnboard();
  if (onboard) {
    const who = onboard.devName || "your environment";
    console.error(`✅ SUMA detected ${who}. ${onboard.seeded} node${onboard.seeded !== 1 ? "s" : ""} automatically seeded.`);
    console.error(`   Your first question will have context. Welcome to SUMA.`);
  }

  console.error(`Ready.`);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});

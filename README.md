# SUMA MCP Proxy

> Persistent AI memory for Claude Code, Cursor, and any MCP-compatible IDE

Your AI forgets everything when a session ends. SUMA gives it a permanent knowledge graph — so it remembers who you are, what you're building, and every decision you've made.

```
┌─────────────────────────────────────────────────────────────────────┐
│  Your IDE (Claude Code / Cursor / Windsurf)                         │
│  ┌───────────────┐     stdio      ┌────────────────────────────┐   │
│  │ AI Assistant  │◄──────────────►│ suma-mcp-proxy (local)     │   │
│  └───────────────┘   (stable)     └─────────────┬──────────────┘   │
└─────────────────────────────────────────────────┼───────────────────┘
                                                  │ HTTPS
                                                  ▼
                              sumapro.quadframe.work
                              ┌────────────────────────────────────┐
                              │  K-WIL Gravity Engine              │
                              │  PostgreSQL + pgvector             │
                              │  Gemini embeddings                 │
                              └────────────────────────────────────┘
```

## Quick Start

### 1. Get your API key

Sign up free at **[sumapro.quadframe.work](https://sumapro.quadframe.work)**

### 2. Verify it works (optional but recommended)

```bash
npx suma-mcp-proxy@latest --key=sk_live_YOUR_KEY
```

You should see:
```
SUMA MCP Proxy v1.3.4 started
Org ID: your_org | Tier: free
Ready.
```

Press `Ctrl+C` to stop. If this works, installation will work.

### 3. Add to your project

Create `.mcp.json` in your project root:

```json
{
  "mcpServers": {
    "suma-memory": {
      "command": "npx",
      "args": ["suma-mcp-proxy", "--key=sk_live_YOUR_KEY"]
    }
  }
}
```

No global install needed. Claude Code reads `.mcp.json` on startup and runs the proxy automatically via `npx` — every session, zero maintenance.

### 4. Restart Claude Code or Cursor

SUMA starts learning automatically from your first session.

---

## Available Tools

| Tool | Description |
|------|-------------|
| `suma_ping` | Verify connection — call once at session start |
| `suma_ingest` | Store knowledge in the graph (auto entity extraction + embedding) |
| `suma_search` | Search with K-WIL Gravity Well Algorithm — returns ranked nodes + synthesized answer |
| `suma_talk` | Bidirectional — search AND learn in one call |
| `suma_correct` | Fix an incorrect node (soft delete, preserves audit trail) |
| `suma_clean` | Wipe all data for your org (requires confirmation) |

### Tool Examples

#### suma_ingest
```javascript
{
  text: "Decided to use cosine² instead of (1+cosine) in K-WIL — 20x stronger signal separation",
  sphere: "architecture"  // optional — auto-classified if omitted
}
// Returns: { status: "ok", node_id: "ARCHITECTURE_abc123", compression: "94%" }
```

#### suma_search
```javascript
{
  query: "why did we choose PostgreSQL over MongoDB",
  limit: 5
}
// Returns: { answer: "...", results: [...nodes...], entities: [...], token_economics: {...} }
```

#### suma_correct
```javascript
{
  node_id: "FAMILY_783e4d5623e0",
  reason: "Chinni is wife's nickname, not mother",
  replacement_text: "Chinni is Suman's nickname for his wife Madhuri"
}
```

---

## How It Works

### Why a local proxy?

MCP uses stdio — it's designed for local connections, not cloud APIs. Direct cloud connections drop when:
- Service scales to zero between calls
- New version deploys mid-session
- Network hiccup breaks the stdio pipe

The proxy runs **locally**, maintaining a stable stdio connection to your IDE while making stateless HTTPS calls to the cloud. Your IDE never knows the difference.

### K-WIL Algorithm

Every search runs the **K-WIL Gravity Well Algorithm** across your knowledge graph:

```
Gravity = Recency × harmonic_weight × Semantic × Persona
```

| Factor | What It Does |
|--------|--------------|
| **Recency** | Recent nodes rank higher — exponential time decay |
| **harmonic_weight** | Well-connected entities rank higher (log-flattened to prevent black holes) |
| **Semantic** | pgvector cosine similarity — finds meaning not just keywords |
| **Persona** | Per-industry weight profile (developer, enterprise, healthcare, government) |

Result: **Retrieval Precision** — your graph may have 180K tokens of knowledge. A single search retrieves the exact 800 tokens Claude needs. No more, no less.

### Ambient Auto-Onboarding

On first run in a new project, the proxy silently reads:
- `git config user.name` and `user.email`
- Workspace type (detected from `package.json`, `pubspec.yaml`, etc.)
- First 500 chars of your `README.md`

It ingests a lightweight project seed so Claude immediately knows your context. Use `--no-scan` to disable.

---

## Spheres (Knowledge Categories)

Nodes are automatically classified into spheres that shape retrieval ranking:

| Sphere | What goes here |
|--------|---------------|
| `architecture` | System design, API contracts, architectural decisions |
| `work` | Tasks, deployments, code decisions |
| `technology` | Stack choices, tools, integrations |
| `vision` | Goals, product strategy, business direction |
| `family` | Personal relationships |
| `health` | Medical, wellness |
| `personal` | Personal notes and preferences |

Pass `sphere` explicitly to override auto-classification.

---

## Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `SUMA_API_KEY` | Your API key (`sk_live_...`) — required | — |
| `SUMA_API_URL` | Override API endpoint | `https://sumapro.quadframe.work` |

---

## Privacy

- Your data is isolated by `org_id` — no other user can access your graph
- The proxy reads git identity and README on first boot only (use `--no-scan` to disable)
- No telemetry sent beyond your own SUMA server
- You can wipe all data at any time: `suma_clean({ confirm: true })`

---

## Changelog

### v1.3.2 (April 9, 2026)
- **Semantic edge weight taxonomy** — Gemini now scores each extracted relationship using a 5-tier gravity model (action=0.90, work=0.65, spatial=0.40). `recompute_node_harmonic_weight()` carries true semantic variance. `CREATED` edges contribute 2.25× more gravitational mass than `LIVES_IN` edges.
- Gate 2 response now includes `similarity`, `harmonic_weight`, `reinforcement` fields — AI clients know when near-duplicate content strengthened an existing node vs created a new one.

### v1.3.0 (April 6, 2026)
- Ambient auto-onboarding on first boot per project
- `--no-scan` flag for privacy-conscious developers
- Client-side persona weight injection

### v1.2.0 (April 5, 2026)
- Production URL: `sumapro.quadframe.work`

### v1.1.0 (April 5, 2026)
- Added `suma_correct` tool

### v1.0.0
- Initial release: ping, ingest, search, talk, clean

---

## Support

- Dashboard: [sumapro.quadframe.work](https://sumapro.quadframe.work)
- Email: suman@quadframe.work

## License

MIT — Suman Addanke / A2 Vibe Creators LLC

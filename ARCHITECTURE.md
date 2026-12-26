# Twiggy Genie — Architecture

## System Overview

```text
  External AI Assistants            Twiggy Genie Web App (React 19 + Vite)
  (Claude / ChatGPT / curl)         [Genie Chat | Restaurants | Orders | MCP]
             │                                    │
             │ Authorization: Bearer twg_mcp_...  │ REST + SSE (/api/*)
             ▼                                    ▼
  ┌─────────────────────────────────────────────────────────────────────┐
  │                 Express Server (server.ts, Port 3000)               │
  │                                                                     │
  │   /mcp  (Streamable HTTP JSON-RPC 2.0)      /api/genie/chat (SSE)   │
  │   • POST  (single/batch RPC + Mcp-Session)  • @google/genai         │
  │   • GET   (SSE notifications / health)      • gemini-helium         │
  │   • DELETE (close session)                  • multi-round tool loop │
  │                   │                                   │             │
  │                   └───────────────┬───────────────────┘             │
  │                                   ▼                                 │
  │                    Shared MCP Tool Dispatcher                       │
  │                 (server/mcp.ts · 16 MCP Tools)                      │
  │          Allergen Guard · Dietary Guard · Confirm Gate              │
  │                                   │                                 │
  │                                   ▼                                 │
  │                   TwiggyStore (server/store.ts)                     │
  │        Auth (scrypt + SHA-256 tokens) · Carts · Orders · Sim        │
  │                     data/twiggy-store.json                          │
  └─────────────────────────────────────────────────────────────────────┘
```

---

## Key Components

1. **Data & Safety Layer (`server/seed.ts`, `server/store.ts`)**
   - Seeded deterministically with 6 Indian cities, 36 restaurants, 180 dishes, 4 promo codes, and 3 demo user personas.
   - Dishes store explicit `isVeg`, `isVegan`, `isGlutenFree`, `isJain`, `spiceLevel`, and `allergens[]`. Intentional allergen-containing items (e.g., *Thai Spicy Peanut Dan Dan Noodles*, *Puneri Peanut Misal Pav*) exist in every city so safety filtering and `add_to_cart` rejections are verifiable end-to-end.
   - State is kept in-memory for low latency and atomically persisted to `data/twiggy-store.json` on mutations.

2. **Authentication & Security Boundaries**
   - Browser sessions use opaque random `Authorization: Bearer` tokens stored strictly in React memory (never persisted in `localStorage` or `sessionStorage`).
   - External MCP clients use per-user `twg_mcp_...` tokens. Only the SHA-256 digest is stored on disk; verification uses `crypto.timingSafeEqual`. Tokens can be rotated instantly from the UI.
   - Custom email/password accounts hash passwords with `crypto.scryptSync` + per-user 16-byte random salt.
   - `GEMINI_API_KEY` stays strictly server-side; the browser never imports `@google/genai`.

3. **Streamable HTTP MCP Server (`server/mcp.ts`)**
   - Implements MCP protocol `2025-03-26` over Streamable HTTP (`POST`, `GET`, `DELETE /mcp`) with `Mcp-Session-Id` ownership enforcement.
   - Exposes **16 tools**, **4 resources** (`twiggy://profile`, `twiggy://cart`, `twiggy://cities`, `twiggy://coupons`), **2 prompts** (`find_safe_meal`, `reorder_favorite`), and public metadata at `/.well-known/mcp.json`.

4. **Genie Web Agent (`server/genie.ts`)**
   - Uses `@google/genai` **Interactions API** (`ai.interactions.create`, `store: false`, `model: 'gemini-helium'`).
   - Tool declarations are generated directly from `MCP_TOOLS` — single source of truth guaranteeing exact parity with `/mcp`.
   - Executes up to 6 tool-calling rounds, emits real-time SSE events (`tool_start`, `tool_result`, `cart_updated`, `dishes`, `order_preview`, `delta`, `done`), and streams the final reply token-by-token.

5. **Order-Status Simulator (`server/store.ts`)**
   - Lifecycle: `confirmed → preparing → out_for_delivery → delivered` (or `cancelled` before dispatch).
   - Supports both manual step advancement (`POST /api/orders/:id/advance` or MCP `advance_order_status`) and an optional per-order server interval timer (`~9s` per stage).

---

## Core Data Model (`src/types/domain.ts`)

- **UserProfile**: `id`, `email`, `name`, `city`, `dietaryPreferences[]`, `allergens[]`, `maxBudget`, `preferredSpice`, `addresses[]`, `tokenPrefix`, `tokenLast4`.
- **Restaurant**: `id`, `name`, `city`, `area`, `cuisines[]`, `rating`, `deliveryMinutes`, `costForTwo`, `isPureVeg`, `isOpen`.
- **Dish**: `id`, `restaurantId`, `price`, `isVeg`, `isVegan`, `isGlutenFree`, `isJain`, `spiceLevel`, `allergens[]`, `calories`, `deliveryMinutes`.
- **CartSummary**: single-restaurant enforced, computed server-side with `subtotal`, `deliveryFee`, `taxes` (5% GST), `discount`, `total`, `allSafe`, `safetyWarnings[]`.
- **Order**: immutable line items snapshot, `deliveryPartner`, `safetyAudit`, `timeline[]`, `status`, `autoSimulate`.

---

## Trade-Offs & Next Steps

| Decision | Trade-off | Next Step in Production |
| --- | --- | --- |
| In-memory + JSON snapshot persistence | Zero external DB setup; works immediately in incognito sandboxes | Swap `TwiggyStore` behind Postgres/Cloud SQL with transactional cart locks |
| Single-restaurant cart policy | Mirrors real Indian food apps (Swiggy/Zomato) for single courier ETA | Add multi-restaurant split checkout queues |
| Static Bearer MCP tokens | Simple copy-paste setup for Claude Desktop, ChatGPT, and curl | Layer OAuth 2.1 + PKCE dynamic client registration for public MCP connectors |
| Explicit `confirm: true` gate | Adds 1 extra confirmation step before charging | Bind cryptographic `quote_token` to cart hash + price expiry validation |

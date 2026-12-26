# Twiggy Genie — Order Food from Any AI Assistant over MCP

Twiggy Genie pairs a **6-city food commerce backend**, a **remote Streamable HTTP MCP server (`/mcp`)** with per-user Bearer authentication and safety guards, and **Genie**, Twiggy's own streaming web chat agent that calls the exact same MCP tools.

---

## Features

- **Twiggy Commerce API (`/api/*`)**: Seeded with **6 Indian cities** (`Bengaluru`, `Mumbai`, `Delhi NCR`, `Hyderabad`, `Chennai`, `Pune`), **36 restaurants**, **180 dishes**, dietary flags (`vegetarian`, `vegan`, `jain`, `gluten-free`), spice levels, explicit allergens, **4 promo codes** (`TWIGGY50`, `SPICE100`, `FREEDEL`, `FIRST15`), per-user carts, and an **order-status simulator**.
- **Remote Streamable HTTP MCP Server (`/mcp`)**: JSON-RPC 2.0 endpoint supporting `POST`, `GET` (SSE), `DELETE` (session teardown), `Mcp-Session-Id`, `/.well-known/mcp.json` discovery, **17 tools**, **4 resources**, and **2 prompts**.
- **Safety Guards Built into Server & MCP**:
  - Allergen conflicts (e.g., peanuts, shellfish, dairy) are automatically excluded during `search_dishes` and blocked on `add_to_cart` unless explicitly overridden.
  - Checkout is safety-gated: `place_order` refuses to charge unless `confirm: true` is passed after previewing with `get_order_preview`.
  - Saved payment methods store only UPI handles, COD preference, or masked card metadata (brand, last 4 digits, expiry — never full PAN or CVV), with scannable `upi://pay` QR codes during checkout.
- **Genie Web App**: Dedicated login/sign-up page (with one-click demo access on boot), streaming chat backed by `@google/genai` (`gemini-helium`) over the Interactions API, expandable live MCP tool call traces, inline safe dish cards, confirmation cards with UPI QR support, docked live cart with saved payment selection, Restaurants menu browser, Orders status simulator, and interactive MCP JSON-RPC tester.

---

## Local Setup

```bash
npm install
cp .env.example .env
# Add your GEMINI_API_KEY in .env
npm run dev
```

For production:

```bash
npm run build
npm start
```

Server listens on `http://localhost:3000` (configurable via `PORT`).

---

## Environment Variables (`.env.example`)

| Variable | Required | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | For Genie chat | Server-side Gemini API key used by `@google/genai` (`gemini-helium`). |
| `APP_URL` | Optional | Public origin used in MCP client config snippets (defaults to request host). |
| `PORT` | Optional | HTTP server listen port (default `3000`). |
| `TWIGGY_DEMO_PASSWORD` | Optional | If set before seeding, enables password login on the 3 demo emails (hashed via `scrypt`). |

---

## Test Logins (One-Click Demo Personas)

The app opens on the **Login & Sign Up** page first. Sign in, create a new account, or pick any of the three one-click test personas below to enter the app. Switch accounts anytime from the top-right Account button.

| Name | Email | City | Dietary Profile | Declared Allergens |
| --- | --- | --- | --- | --- |
| Maya Rao | `maya@twiggy.app` | Bengaluru | Vegetarian | `peanuts` |
| Arjun Kulkarni | `arjun@twiggy.app` | Mumbai | All diets | `shellfish` |
| Ananya Reddy | `ananya@twiggy.app` | Hyderabad | Vegan | `dairy`, `tree-nuts` |

Each user receives a unique **per-user MCP Bearer token** (`twg_mcp_...`), stored as a SHA-256 hash server-side and rotatable anytime from the **MCP** tab.

---

## Remote MCP Tools (`/mcp`)

| Tool | Safety Category | Description |
| --- | --- | --- |
| `get_user_profile` | read | Active city, dietary rules, allergens, budget, addresses |
| `list_payment_methods` | read | Saved masked payment methods (UPI, masked Card, COD) |
| `search_restaurants` | read | Filter restaurants by city, cuisine, ETA, rating, pure veg |
| `get_restaurant_menu` | read | Annotated restaurant menu with allergen safety checks |
| `search_dishes` | read | Cross-restaurant search filtering spice, budget, ETA, veg, allergens |
| `check_dish_safety` | read | Explicit single-dish audit against profile & extra rules |
| `get_cart` | read | Live cart items, totals, GST, delivery fee, safety warnings |
| `add_to_cart` | safety-gated | Enforces allergen/dietary guards & single-restaurant rule |
| `update_cart_item` | write | Adjust quantity (`0` removes) or kitchen instructions |
| `clear_cart` | write | Empty the active cart |
| `apply_coupon` | write | Apply `TWIGGY50`, `SPICE100`, `FREEDEL`, or `FIRST15` |
| `get_order_preview` | read | Generate itemized quote & `quote_token` before charging |
| `place_order` | safety-gated | Executes **only** with `confirm: true` |
| `get_order_status` | read | Live order timeline, partner info, and safety audit |
| `list_orders` | read | Active & historical orders for the authenticated user |
| `advance_order_status` | write | Simulator step (`confirmed → preparing → out_for_delivery → delivered`) |
| `cancel_order` | safety-gated | Cancels orders still in `confirmed` or `preparing` stage |

### Quick `curl` Test

```bash
curl -X POST http://localhost:3000/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "Authorization: Bearer <YOUR_TWIGGY_MCP_TOKEN>" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

---

## Feature Status

- [x] 6-city seeded commerce catalog (36 restaurants, 180 dishes)
- [x] Allergen & dietary safety engine (explicit peanut traps included)
- [x] Per-user carts, coupons, GST/delivery pricing
- [x] Two-step order preview + explicit confirmation checkout gate
- [x] Order-status simulator (manual step + server auto-advance timer)
- [x] Streamable HTTP `/mcp` server with Bearer auth & token rotation
- [x] Genie streaming web agent (visible tool traces + inline dish/confirm cards)
- [x] Live JSON-RPC MCP tool tester & Claude/ChatGPT/curl snippets

---

## AI Usage Log

- Built with AI assistance for full-stack TypeScript scaffolding, food photography generation, Express Streamable HTTP MCP routing, `@google/genai` Interactions API tool-calling loop, and React/Tailwind UI layout.
- All MCP tool schemas, allergen safety invariants, password hashing (`scrypt`), token hashing (`sha256` + `timingSafeEqual`), and checkout confirmation gating are implemented and executed server-side.

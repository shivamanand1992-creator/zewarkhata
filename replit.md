# ZewarKhata Invoicing

A GST-compliant invoicing web application for jewellers. Allows jewellers to create multi-item invoices with automatic GST and making-charge calculations, download professional PDFs, and view a monthly sales dashboard.

## Run & Operate

- `pnpm --filter @zewarkhata/api-server run dev` — run the API server (port 8080)
- `pnpm --filter @zewarkhata/frontend run dev` — run the frontend (auto-assigned port)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string, `JWT_SECRET` — secret for signing login JWTs (see `.env.example`)

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- Frontend: React 19 + Vite + Wouter + TanStack Query + Tailwind CSS + shadcn/ui
- Auth: self-hosted email/password (bcrypt + JWT), no third-party auth provider
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod v3 (`zod`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec → `lib/api-client-react`, `lib/api-zod`)
- PDF: pdfkit
- Build: esbuild (CJS bundle)

## Where things live

- `lib/api-spec/openapi.yaml` — API contract (source of truth)
- `lib/api-client-react/src/generated/` — generated React Query hooks + schemas
- `lib/api-zod/src/generated/` — generated Zod schemas for server validation
- `lib/db/src/schema/` — Drizzle ORM table definitions
- `artifacts/api-server/src/routes/` — Express route handlers
- `artifacts/api-server/src/routes/auth.ts` — register/login/me (bcrypt + JWT)
- `artifacts/api-server/src/lib/env.ts` — required env vars, validated at boot
- `artifacts/api-server/src/lib/gst-calc.ts` — server-authoritative GST math
- `artifacts/api-server/src/lib/pdf.ts` — pdfkit PDF generator
- `artifacts/jewellers/src/pages/` — React page components
- `artifacts/jewellers/src/components/layout.tsx` — App shell with sidebar nav

## Architecture decisions

- Contract-first API: OpenAPI spec → codegen for both client hooks and server validation schemas
- Auth is a Bearer JWT attached manually by the frontend, never sent automatically by the browser — CORS is locked to same-origin by default (opt-in `ALLOWED_ORIGIN`) since there's nothing cross-origin to support
- `requireAuth`/`JWT_SECRET` fails fast at server boot if unset (`lib/env.ts`), rather than silently falling back to a dev secret in production
- GST rates are fixed per Indian jewellery rules: 3% on jewel value, 5% on making charges — computed server-side from trusted inputs (`lib/gst-calc.ts`), never trusted from the client
- Place of supply / jurisdiction on the invoice PDF and GST report is derived from the shop's own profile `state`, per shop — not hardcoded to any one city
- PDF is generated server-side using pdfkit on demand (not stored)
- Invoice numbers auto-increment per user: `INV-001`, `INV-002`, …

## Product

- Landing page for unauthenticated users with feature overview
- Email/password sign in / sign up
- Dashboard: 6 stat cards + monthly GST bar chart + 5 recent invoices
- Invoices list with search by customer name or invoice number
- New invoice form: customer details + multi-item entries with auto-calculated amounts, making charges, and GST
- Invoice detail view with itemized breakdown and totals
- PDF download from invoice detail page
- GST filing report (JSON preview + Excel export) for a date range
- Shop profile page for business details (shop name, GST number, UPI ID, address, state)

## User preferences

- Indian jewellery business, any state (not tied to one city)
- Indian currency formatting (₹ with en-IN locale)
- GST rates: Jewel 3%, Making Charges 5%

## Gotchas

- Use `zod` (v3) not `zod/v4` for form schemas — `@hookform/resolvers/zod` expects v3 types
- `pdfkit` requires `@swc/helpers` as a peer dep — must be in `api-server` dependencies
- API server routes return 401 JSON (not a redirect) for unauthenticated requests — this is correct
- Login/register are rate-limited (5 attempts / 15 min per IP)

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details

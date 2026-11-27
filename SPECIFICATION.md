# NIUX Application Architecture & Design Specifications

## 1. Architecture Overview
This application follows a **Headless / Service-Oriented Architecture** designed for Cloudflare's Edge ecosystem, with full **Local Testing Mode** support using static seed data persisted in `localStorage`.

### The Stack
- **Frontend (UI):** React 18 + TypeScript + Vite + Tailwind CSS (Deployed on **Cloudflare Pages**).
- **API Layer (Middleware):** **Cloudflare Pages Functions** (Powered by **Workers** in `./functions/`).
- **Database:** **Cloudflare D1** (SQLite at the Edge, schema in `./db/schema.sql`).
- **Edge Redirects (Optional):** **Cloudflare KV** (`REDIRECTS_KV` binding for `REDIRECT` record forwarding).
- **State Management:** React Context (`Auth`, `Language`, `Config`, `UI`, `Theme`).
- **Routing:** SPA History API Routing synchronized with `ViewType` and shareable deep links (`/marketplace`, `/domain/:name`, `/register/:name`, `/settings/:id`, `/dashboard`, `/admin`, `/pricing`, `/community`).

## 2. Directory Structure
All frontend source code resides cleanly under `./src/`:
* `./src/locales/`: Bilingual translation dictionaries (`zh.ts`, `en.ts`).
* `./src/contexts/`: Global state providers (`AuthContext`, `ConfigContext`, `LanguageContext`, `ThemeContext`, `UIContext`).
* `./src/services/`: Hybrid data access layer (`domainService`, `userService`, `showcaseService`, `communityService`, `systemService`, `auditService`) supporting both Local Mock + `localStorage` persistence and Cloudflare D1 APIs.
* `./src/pages/`: Top-level views (`Home`, `Marketplace`, `DomainDetails`, `DomainRegistration`, `UserDashboard`, `DomainSettings`, `AdminDashboard`, `Pricing`, `Community`).
* `./src/components/`: Reusable UI, Layout, Auth, Home, and Admin components.
* `./src/utils/validators.ts`: Subdomain label validation, reserved-word blocklist, public IPv4 validation, safe URL guards, and DNS presets.
* `./src/types.ts` & `./src/constants.ts`: Global TypeScript interfaces and local test seed data.
* `./functions/`: Cloudflare Pages Functions backend API (`/api/*`) and global middleware (`_middleware.ts`).
* `./db/schema.sql` & `./wrangler.toml`: D1 database schema and Cloudflare Pages deployment configuration.

## 3. Security Architecture
* **Authentication & Access Control:**
  - Production API routes verify `Authorization: Bearer <token>` against Logto OIDC `/oidc/me` and enrich roles/plans from D1 `users`.
  - Development mock tokens are disabled by default and strictly gated behind `ALLOW_DEV_MOCK_AUTH=true`.
  - Client access tokens are held in memory rather than `localStorage`.
  - Domain DNS mutation routes enforce authentication (`401`), domain ownership (`403`), plan record-type permissions (`403`), and CNAME exclusivity (`409`).
* **Input & Output Safety:**
  - All SQL queries strictly use D1 `.bind()` parameterized statements.
  - Subdomain labels are validated against RFC 1123 rules and a reserved-word blocklist (modeled after `is-a-dev` / `open-domains`).
  - `A` records block loopback, RFC1918 private, and link-local IP addresses.
  - Dynamic URLs (`REDIRECT`, showcase links, logos) are validated to allow only `http:` / `https:`.
  - CORS enforces same-origin or explicit `ALLOWED_ORIGINS` allowlist instead of wildcard `*`.

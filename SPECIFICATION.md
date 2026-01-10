
# NIUX Application Architecture & Design Specifications

## 1. Architecture Overview
This application follows a **Headless / Service-Oriented Architecture** designed for Cloudflare's Edge ecosystem.

### The Stack
- **Frontend (UI):** React 18 + TypeScript (Deployed on **Cloudflare Pages**).
- **API Layer (Middleware):** **Cloudflare Pages Functions** (Powered by **Workers**). 
    *   *Note:* `functions/` directory maps automatically to Workers logic.
    *   **CRITICAL:** The frontend CANNOT access D1 directly. It must request data via this Worker API.
- **Database:** **Cloudflare D1** (SQLite at the Edge). Accessed only by the Worker.
- **State Management:** React Context (Auth, Language, Config, UI).
- **Routing:** Client-side State Routing (ViewType).

> **Deployment Note:** We use **Cloudflare Pages** as the deployment vehicle. It hosts the static React assets AND compiles the `functions/` directory into a Worker automatically. This is the modern "Full Stack on Edge" pattern.

## 2. Directory Structure (CRITICAL)
**Root Strategy:** The project root IS the source root. 
**RULE:** Do NOT use a `src/` directory. All source files must reside in the root or their respective feature folders (e.g., `components/`, `pages/`).

*   `./index.tsx`: Entry point.
*   `./index.css`: Global styles (Tailwind imports).
*   `./locales/`: Translation dictionaries.
*   `./contexts/`: Global state providers.
*   `./services/`: Data access layer.
*   `./pages/`: High-level view components.
*   `./components/`: Reusable UI components.
*   `./types.ts`: Global TypeScript interfaces.
*   `./constants.ts`: Mock data and static configs.
*   `./functions/`: Backend API (Cloudflare Pages Functions).

## 3. Security Architecture
*   **Authentication:** Logto (OIDC) or Local Mock.
*   **Validation:** Backend must validate all inputs in `functions/utils/security.ts`.
*   **Database:** Use D1 parameterized queries (`bind()`) to prevent SQL injection.

## 4. Design System
- **Framework:** Tailwind CSS.
- **Theme:** Dark Mode by default (`class="dark"` in html).
- **Primary Color:** `#137fec` (Blue).
- **Fonts:** Inter & Material Symbols Outlined.

## 5. Deployment Checklist
1.  **Build Command:** `npm run build` (Vite).
2.  **Output Directory:** `dist`.
3.  **Environment Variables:**
    *   `LOGTO_ENDPOINT`: Your Logto instance URL.
4.  **D1 Binding:** Bind variable `DB` to your D1 database in Pages Settings.

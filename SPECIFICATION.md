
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

## 2. Directory Structure & File Placement
**Root Strategy:** The project root is the source root. **Do NOT create a nested `src/` directory.**

*   `./locales/`: Translation dictionaries.
*   `./contexts/`: Global state providers.
*   `./services/`: Data access layer. **Note:** Services should toggle between `MOCK_DATA` and `fetch(WORKER_URL)` based on `config.dataProvider`.
*   `./pages/`: High-level view components.
*   `./components/`: Reusable UI components.
*   `./types.ts`: Global TypeScript interfaces.
*   `./constants.ts`: Mock data and static configs.
*   `./functions/`: Backend API (Cloudflare Pages Functions).
    *   `./functions/api/`: API Endpoints (mapped to `/api/*`).
    *   `./functions/_middleware.ts`: Global error handling & CORS.

## 3. Security Architecture (NEW)

### 3.1 Authentication Gap
*   **Current State:** Frontend uses Mock Auth. Backend APIs are publicly accessible.
*   **Future State (Logto):** 
    1. Frontend acquires JWT from Logto.
    2. Frontend sends JWT in `Authorization: Bearer <token>` header.
    3. `functions/_middleware.ts` validates the signature.
    4. `request.data.user` is populated for downstream functions.

### 3.2 Input Validation
*   **Frontend:** User experience validation (UI feedback).
*   **Backend:** Security validation (`functions/utils/security.ts`). **NEVER trust frontend input.**
*   **SQL Injection:** STRICTLY use D1 `bind()` parameters. No string concatenation for SQL queries.

### 3.3 Infrastructure Security
*   **CORS:** Managed by `functions/_middleware.ts`.
*   **Rate Limiting:** Relies on Cloudflare's default DDoS protection for Free tier (100k req/day limit acts as a hard cap).

## 4. Data Flow & D1 Configuration
### Development Mode (Local Mock)
- `config.dataProvider = 'local'`
- App uses data from `constants.ts`.
- No network requests are made.

### Production Mode (D1 via Pages Functions)
- `config.dataProvider = 'd1'`
- **Deployment:** `npx wrangler pages deploy dist`
- **Flow:** `Frontend` -> `fetch('/api/endpoint')` -> `Pages Function (Worker)` -> `env.DB.prepare()...` -> `D1`.
- **Note:** Because Pages hosts both Frontend and API on the same domain, `apiBaseUrl` can be left empty in the config.

## 5. Internationalization (i18n)
- **Default:** Chinese (zh).
- **Supported:** Chinese (zh), English (en).

## 6. Authentication (Logto)
- **Frontend Responsibility:** Trigger redirect to Logto. Store tokens/user info in Context.
- **Role Mapping:** `AuthContext` maps Logto roles/claims to App roles (`admin` | `user`).

## 7. Design System
- **Tailwind CSS** with semantic colors defined in `index.html` (CSS Variables).
- **Primary Color:** `#137fec` (Blue).
- **Dark Mode:** Class-based (`.dark`).

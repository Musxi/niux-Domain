/// <reference types="astro/client" />

interface D1Result<T = unknown> {
  results: T[];
  success: boolean;
  meta: any;
  error?: string;
}

interface D1PreparedStatement {
  bind(...values: any[]): D1PreparedStatement;
  first<T = unknown>(colName?: string): Promise<T | null>;
  run<T = unknown>(): Promise<D1Result<T>>;
  all<T = unknown>(): Promise<D1Result<T>>;
  raw<T = unknown>(): Promise<T[]>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
  dump(): Promise<ArrayBuffer>;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
  exec<T = unknown>(query: string): Promise<D1Result<T>>;
}

interface KVNamespace {
  get(key: string, type?: 'text' | 'json'): Promise<any>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

interface Fetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

interface CloudflareEnv {
  DB?: D1Database;
  REDIRECTS_KV?: KVNamespace;
  BAND_FEED?: Fetcher;
  AI?: { run(model: string, inputs: Record<string, unknown>): Promise<any> };
  // Better Auth Server-Side Secrets & OAuth Providers (Configure in Cloudflare Pages Dashboard)
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  ADMIN_EMAILS?: string;
  // Band Auth (OIDC + Custom Headless UI)
  BAND_AUTH_ISSUER?: string;
  BAND_AUTH_CLIENT_ID?: string;
  BAND_AUTH_CLIENT_SECRET?: string;
  BAND_AUTH_CANONICAL_ORIGIN?: string;
  BAND_AUTH_ADMIN_SUBS?: string;
  BAND_AUTH_LOGIN_MODE?: 'headless' | 'oidc';
  BAND_AUTH_TRANSPORT_MODE?: 'auto' | 'proxy' | 'direct';
  // Band Feed (Content Engine & AI Model Proxy)
  BAND_FEED_BASE_URL?: string;
  BAND_FEED_TOKEN?: string;
  BAND_FEED_SITE_ID?: string;
  BAND_FEED_WEBHOOK_SECRET?: string;
  ENCRYPTION_MASTER_KEY?: string;
  // Cloudflare DNS & Anti-Abuse Secrets
  CF_API_TOKEN?: string;
  CF_ZONE_ID?: string;
  TURNSTILE_SECRET_KEY?: string;
  HCAPTCHA_SECRET_KEY?: string;
  // Security & Edge Routing
  ALLOWED_ORIGINS?: string;
  PRIMARY_APP_HOSTS?: string;
  NIUX_NEWS_TRANSLATION_READ?: string;
  ALLOW_OSS_DEMO?: string;
  ALLOW_DEV_MOCK_AUTH?: string;
  SESSION_SECRET?: string;
  CRON_SECRET?: string;
  SITE_URL?: string;
  // 用户自有的 GitHub token，用于开源项目库每日增量采集。
  GITHUB_TOKEN?: string;
}

declare namespace App {
  interface Locals {
    runtime?: {
      env: CloudflareEnv;
      cf?: Record<string, unknown>;
      ctx?: {
        waitUntil(promise: Promise<unknown>): void;
      };
    };
    env: CloudflareEnv;
    lang: 'zh' | 'en';
    origin: string;
    user: import('./types').User | null;
  }
}

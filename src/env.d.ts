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

interface CloudflareEnv {
  DB?: D1Database;
  REDIRECTS_KV?: KVNamespace;
  // Better Auth Server-Side Secrets & OAuth Providers (Configure in Cloudflare Pages Dashboard)
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  ADMIN_EMAILS?: string;
  // Cloudflare DNS & Anti-Abuse Secrets
  CF_API_TOKEN?: string;
  CF_ZONE_ID?: string;
  TURNSTILE_SECRET_KEY?: string;
  HCAPTCHA_SECRET_KEY?: string;
  // Security & Edge Routing
  ALLOWED_ORIGINS?: string;
  PRIMARY_APP_HOSTS?: string;
  ALLOW_DEV_MOCK_AUTH?: string;
  SESSION_SECRET?: string;
  SITE_URL?: string;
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

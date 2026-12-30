# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :---: |
| `v1.x` | ✅ Supported |

---

## 🛡️ NutriSense Security Boundaries

NutriSense is engineered with strict server/client isolation and database-level access controls:

- **Server-Only Secret Isolation:** All AI chat, Vision scanning, MCP, and automation credentials (`GROQ_API_KEY`, `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `N8N_WEBHOOK_SECRET`) are restricted strictly to serverless/Express proxy endpoints (`/api/chat`, `/api/scan`, `/api/mcp`, `/api/fitjourney-automation`) with zero secrets exposed in browser bundles.
- **Supabase Row-Level Security (RLS):** Every user data table across our PostgreSQL migrations and the `avatars` Storage bucket enforces strict `auth.uid()` ownership policies so users can only read and write their own records.
- **Hardened Dynamic MCP Authentication (`/api/mcp`):** Personal Access Tokens (`ns_mcp_...`) are stored exclusively as **SHA-256 hashes** (`public.mcp_api_keys`), capped per account, and protected by a **2-tier anti-spam shield** (warm-memory edge IP rate limiting + atomic account-wide PostgreSQL quotas in `public.mcp_user_quotas`) plus a `64 KB` request body limit and secret redaction on error responses.
- **SSRF-Safe Webhook Allowlisting:** Outbound FitJourney automation requests (`/api/fitjourney-automation`) validate configured webhook origins and enforce authenticated shared-secret headers to prevent Server-Side Request Forgery (SSRF).

---

## 📩 Reporting a Vulnerability

**Please do NOT open a public GitHub issue for security vulnerabilities.**

Instead, report potential security bugs responsibly through either of the following private channels:

1. **GitHub Private Vulnerability Reporting:** Use the **Security → Advisories → Report a vulnerability** workflow on [suvik125/NutriSense](https://github.com/suvik125/NutriSense/security/advisories).
2. **Direct Maintainer Email:** Send a confidential report to **`suviksarkerronggon@gmail.com`**.

### What to Include in Your Report
- A clear description of the vulnerability and affected endpoint, file, or component.
- Step-by-step reproduction instructions (or a minimal proof of concept).
- Expected security impact and any suggested remediation, if known.

### Response Timeline
We aim to acknowledge all security reports within **48 hours** and will coordinate directly with reporters on investigation, remediation, and responsible disclosure once a fix is verified.

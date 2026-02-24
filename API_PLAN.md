# API Plan — Wix ↔ HubSpot Integration

This document lists every API used per feature, why it was chosen, and how it is called.

---

## Feature #1 — Bi-Directional Contact Sync

### Wix APIs

| API | Endpoint | Method | Why |
|---|---|---|---|
| **Wix Contacts v4** | `/contacts/v4/contacts/{contactId}` | `GET` | Read a Wix contact by ID before syncing to HubSpot |
| **Wix Contacts v4** | `/contacts/v4/contacts` | `POST` | Create a new Wix contact when a new HubSpot contact is received via webhook |
| **Wix Contacts v4** | `/contacts/v4/contacts/{contactId}` | `PATCH` | Update an existing Wix contact when HubSpot sends a `contact.propertyChange` event |
| **Wix Contacts v4** | `/contacts/v4/contacts/search` | `POST` | Find an existing Wix contact by email to avoid duplicates before creating |

### HubSpot APIs

| API | Endpoint | Method | Why |
|---|---|---|---|
| **HubSpot CRM Contacts** | `/crm/v3/objects/contacts/{id}` | `GET` | Read a HubSpot contact (including `last_sync_source` property) to check if a write originated from Wix — prevents infinite sync loops |
| **HubSpot CRM Contacts** | `/crm/v3/objects/contacts` | `POST` | Create a new HubSpot contact when a new Wix contact is detected |
| **HubSpot CRM Contacts** | `/crm/v3/objects/contacts/{id}` | `PATCH` | Update a HubSpot contact when a Wix contact is updated |
| **HubSpot CRM Contacts** | `/crm/v3/objects/contacts/search` | `POST` | Find a HubSpot contact by email to determine whether to create or update (upsert) |
| **HubSpot Properties API** | `/crm/v3/properties/contacts` | `GET` | Fetch all available HubSpot contact properties to populate the field mapping UI dropdowns |
| **HubSpot Webhooks API** | _(subscription config)_ | — | Subscribe to `contact.creation` and `contact.propertyChange` events so HubSpot pushes changes to our backend in real time instead of polling |
| **HubSpot OAuth 2.0** | `/oauth/authorize` | `GET` (redirect) | Start the OAuth Authorization Code flow — redirects the user to HubSpot to grant permission |
| **HubSpot OAuth 2.0** | `/oauth/v1/token` | `POST` | Exchange the authorization code for access + refresh tokens; also used to refresh expired tokens |

### How Loop Prevention Works

1. Every time our backend writes a contact to HubSpot, it sets a custom property `last_sync_source = "wix"` and a unique `last_sync_id`.
2. When HubSpot fires a webhook for that same contact, our backend reads `last_sync_source` before processing.
3. If `last_sync_source === "wix"`, the webhook is skipped — the change originated from us, not from a real HubSpot user action.
4. A bidirectional ID mapping (`WixContactId ↔ HubSpotContactId`) is stored persistently so future updates always match the correct records without re-searching by email.

---

## Feature #2 — Form & Lead Capture with Attribution

### Wix APIs

| API | Usage | Why |
|---|---|---|
| **Wix site-side JS** (`src/site/form-handler.js`) | Intercepts Wix form submission event | Captures form field values and attaches UTM parameters from the page URL before sending to backend |

### HubSpot APIs

| API | Endpoint | Method | Why |
|---|---|---|---|
| **HubSpot CRM Contacts** (upsert) | `/crm/v3/objects/contacts/search` + `/crm/v3/objects/contacts` or `PATCH` | `POST` / `PATCH` | Creates a new HubSpot contact if none exists for the submitted email, or updates the existing one — preserves attribution data on the existing record |

### UTM & Attribution Mapping

Form submissions capture the following and store them as HubSpot contact properties:

| Form / URL data | HubSpot property | Notes |
|---|---|---|
| `utm_source` | `hs_analytics_source` + `utm_source` | Maps to HubSpot's built-in analytics source |
| `utm_medium` | `utm_medium` | Stored as custom property |
| `utm_campaign` | `hs_analytics_last_touch_converting_campaign` + `utm_campaign` | Maps to HubSpot's campaign field |
| `utm_term` | `utm_term` | Stored as custom property |
| `utm_content` | `utm_content` | Stored as custom property |
| Page URL | `hs_analytics_last_url` + `page_url` | The Wix page the form was submitted from |
| Referrer | `referrer_url` | Where the visitor came from |
| Submission timestamp | `form_submitted_at` | ISO 8601 UTC timestamp |

---

## Security & Connection

| Requirement | Implementation |
|---|---|
| **OAuth 2.0** | HubSpot Authorization Code flow — user authorizes in HubSpot, tokens returned to backend only (never to browser) |
| **Token storage** | Tokens encrypted at rest using AES-256-GCM with a key derived from `API_SECRET`; stored in `data/tokens.json` on the server |
| **Token refresh** | `getValidAccessToken()` checks expiry before every API call; automatically refreshes via `/oauth/v1/token` if within 60 seconds of expiry |
| **Least privilege scopes** | Only `crm.objects.contacts.read`, `crm.objects.contacts.write`, and `oauth` — no broader CRM or account access |
| **Webhook verification** | Every inbound HubSpot webhook is verified using HMAC-SHA256 (`X-HubSpot-Signature` header) before any processing occurs |
| **No tokens in frontend** | All HubSpot API calls are made server-side; the browser only sees connection status (true/false) |
| **Safe logging** | No tokens or PII are logged anywhere in the codebase |

---

## Internal Backend API

These are the REST endpoints exposed by the Express backend, consumed by the dashboard and by Wix site-side scripts.

| Endpoint | Method | Auth | Purpose |
|---|---|---|---|
| `/api/hubspot/oauth/start` | `GET` | Public | Initiates HubSpot OAuth flow (redirects to HubSpot) |
| `/api/hubspot/oauth/callback` | `GET` | Public | Receives OAuth code from HubSpot; exchanges for tokens |
| `/api/hubspot/status` | `GET` | Public | Returns `{ connected: true/false }` for dashboard status display |
| `/api/hubspot/properties` | `GET` | Public* | Returns list of HubSpot contact properties for mapping UI dropdowns |
| `/api/hubspot/disconnect` | `POST` | API key (prod) | Deletes stored tokens, disconnects HubSpot |
| `/api/mapping` | `GET` | Public | Returns saved field mapping rules for the current instance |
| `/api/mapping` | `POST` | API key (prod) | Saves new field mapping rules |
| `/api/sync/wix-to-hubspot` | `POST` | API key (prod) | Manually triggers sync of a Wix contact to HubSpot |
| `/api/webhooks/hubspot` | `POST` | Signature verified | Receives `contact.creation` and `contact.propertyChange` from HubSpot |
| `/api/form-submit` | `POST` | Public | Receives Wix form submissions with UTM data; upserts HubSpot contact |
| `/api/health` | `GET` | Public | Health check endpoint |

\* Self-protecting — returns `401` if no valid HubSpot token exists.

---

## Technology Choices

| Choice | Reason |
|---|---|
| **Express.js** | Lightweight, minimal setup; well-suited for a self-hosted integration backend |
| **@hubspot/api-client** | Official HubSpot SDK — handles request signing, pagination, and type safety |
| **axios** | Used for Wix Contacts API calls (Wix has no official Node SDK for Contacts v4) |
| **Wix CLI / Self-Hosted hybrid** | Wix CLI app (`my-custom-app/`) provides the embedded dashboard panel in Wix; the Express backend is self-hosted for full control over sync logic and token storage |
| **File-based JSON store** | Simple, zero-dependency persistence for tokens, mappings, and contact ID index — suitable for single-instance deployment; can be replaced with any database |
| **React + Vite** | Fast dev server with HMR; dashboard builds to static files served by the Express backend in production |

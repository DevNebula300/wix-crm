# Wix ↔ HubSpot Integration

A self-hosted Wix app that provides bi-directional contact sync between Wix and HubSpot, form/lead capture with UTM attribution, and a dashboard UI for managing the connection and field mapping.

---

## Features

| Feature | Details |
|---|---|
| **OAuth 2.0 connection** | Secure HubSpot connect/disconnect from the dashboard |
| **Bi-directional contact sync** | Wix → HubSpot and HubSpot → Wix with loop prevention |
| **Infinite-loop prevention** | Tracks `last_sync_source` + correlation IDs; skips own writes |
| **Conflict resolution** | Last-updated-wins using HubSpot `lastmodifieddate` |
| **Field mapping UI** | Per-instance table: Wix field → HubSpot property, direction, transform |
| **Form & lead capture** | Wix form → HubSpot contact with full UTM + referrer attribution |
| **Encrypted token storage** | OAuth tokens encrypted at rest (AES-256-GCM) in `data/tokens.json` |
| **Webhook signature verification** | HubSpot `X-HubSpot-Signature` HMAC-SHA256 verified before processing |
| **API key protection** | Internal endpoints protected by `x-api-key` header |
| **Persistent storage** | Mappings and contact ID index survive server restarts (JSON files in `data/`) |

---

## Architecture

```
┌─────────────────┐       OAuth / API        ┌──────────────────┐
│   Wix Dashboard │ ─────────────────────── ▶│  Express Backend  │
│   (React UI)    │ ◀─────────────────────── │  (Node.js / ESM)  │
└─────────────────┘                          └────────┬─────────┘
                                                      │
                                          ┌───────────┴──────────┐
                                          │                      │
                                   ┌──────▼──────┐    ┌──────────▼──────┐
                                   │  HubSpot    │    │  Wix Contacts   │
                                   │  CRM API    │    │  API v4         │
                                   └─────────────┘    └─────────────────┘
```

**Data flow (Wix → HubSpot):**
1. Wix contact event triggers `POST /api/sync/wix-to-hubspot`
2. Backend applies field mapping rules
3. Stamps `last_sync_source = "wix"` on the HubSpot record
4. Stores Wix ↔ HubSpot ID mapping for future updates

**Data flow (HubSpot → Wix):**
1. HubSpot sends webhook to `POST /api/webhooks/hubspot`
2. Backend verifies HMAC-SHA256 signature
3. Checks `last_sync_source` — skips if Wix wrote it (loop prevention)
4. Applies reverse field mapping and upserts the Wix contact

---

## APIs Used

### Feature #1 — Bi-Directional Contact Sync

| API | Usage |
|---|---|
| **Wix Contacts API v4** `GET /contacts/v4/contacts/{id}` | Read Wix contact for sync |
| **Wix Contacts API v4** `POST /contacts/v4/contacts` | Create new Wix contact |
| **Wix Contacts API v4** `PATCH /contacts/v4/contacts/{id}` | Update existing Wix contact |
| **Wix Contacts API v4** `POST /contacts/v4/contacts/search` | Find contact by email |
| **HubSpot CRM Contacts API** `GET /crm/v3/objects/contacts/{id}` | Read HubSpot contact |
| **HubSpot CRM Contacts API** `POST /crm/v3/objects/contacts` | Create HubSpot contact |
| **HubSpot CRM Contacts API** `PATCH /crm/v3/objects/contacts/{id}` | Update HubSpot contact |
| **HubSpot CRM Contacts API** `POST /crm/v3/objects/contacts/search` | Find by email |
| **HubSpot Properties API** `GET /crm/v3/properties/contacts` | List available properties for mapping UI |
| **HubSpot Webhooks API** `contact.creation` + `contact.propertyChange` | Inbound HubSpot → Wix sync trigger |
| **HubSpot OAuth 2.0** `/oauth/authorize` + `/oauth/v1/token` | Connect/refresh tokens |

### Feature #2 — Form & Lead Capture

| API | Usage |
|---|---|
| **HubSpot CRM Contacts API** (upsert by email) | Create/update HubSpot contact from form submission |
| **HubSpot Custom Properties** | Store UTM params: `utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content` |
| **HubSpot Analytics Properties** | `hs_analytics_source`, `hs_latest_source`, `hs_analytics_last_url` |
| **Custom contact properties** | `page_url`, `referrer_url`, `form_submitted_at` |

---

## Setup

### Prerequisites

- Node.js 18+
- A [HubSpot developer account](https://developers.hubspot.com/) with an OAuth App
- A publicly accessible URL for production (use [ngrok](https://ngrok.com/) for local dev)

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
```

Edit `.env`:

```env
HUBSPOT_CLIENT_ID=your_hubspot_client_id
HUBSPOT_CLIENT_SECRET=your_hubspot_client_secret
BASE_URL=https://your-public-url.com   # or http://localhost:3000 for local dev
API_SECRET=generate-a-random-32-char-hex-string
VITE_API_SECRET=same-value-as-API_SECRET
```

Generate a secure `API_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 3. Configure HubSpot OAuth App

In [developers.hubspot.com](https://developers.hubspot.com/) → Apps → Your App → Auth:

- **Redirect URL**: `https://your-public-url.com/api/hubspot/oauth/callback`
- **Scopes**: `crm.objects.contacts.read`, `crm.objects.contacts.write`, `oauth`

### 4. Configure HubSpot Webhooks (for HubSpot → Wix sync)

In your HubSpot app → Webhooks:

- **Target URL**: `https://your-public-url.com/api/webhooks/hubspot`
- **Subscriptions**: `contact.creation`, `contact.propertyChange`

### 5. Start the backend

```bash
npm run dev        # development (auto-restarts)
# or
npm start          # production
```

### 6. Start the dashboard (development)

```bash
npm run dashboard  # opens http://localhost:5173
```

### 7. Build dashboard for production

```bash
npm run build:dashboard
npm start          # serves built dashboard from /
```

---

## UTM Attribution in HubSpot

Form submissions from Wix store UTM parameters as standard HubSpot analytics properties:

| Form field | HubSpot property |
|---|---|
| `utm_source` | `hs_analytics_source` + `utm_source` |
| `utm_medium` | `utm_medium` |
| `utm_campaign` | `hs_analytics_last_touch_converting_campaign` + `utm_campaign` |
| `utm_term` | `utm_term` |
| `utm_content` | `utm_content` |
| Page URL | `hs_analytics_last_url` + `page_url` |
| Referrer | `referrer_url` |
| Timestamp | `form_submitted_at` |

---

## Security

- **OAuth tokens** are encrypted at rest using AES-256-GCM with a key derived from `API_SECRET`
- **Webhook payloads** are verified using HMAC-SHA256 (`X-HubSpot-Signature` header)
- **Internal API endpoints** require an `x-api-key` header matching `API_SECRET`
- **Tokens are never logged or exposed to the browser**
- The `data/` directory (tokens, mappings) is excluded from git via `.gitignore`

---

## Project Structure

```
wix-crm/
├── src/
│   ├── backend/
│   │   ├── server.js        # Express server + routes + auth middleware
│   │   ├── oauth.js         # HubSpot OAuth 2.0 flow
│   │   ├── hubspot.js       # HubSpot API client wrapper
│   │   ├── wix-contacts.js  # Wix Contacts API wrapper
│   │   ├── sync.js          # Bi-directional sync logic
│   │   ├── webhooks.js      # Webhook handler + signature verification
│   │   ├── formHandler.js   # Form submission → HubSpot with UTM
│   │   ├── fieldMapping.js  # Mapping rules + transforms
│   │   ├── store.js         # Persistent file-based storage (encrypted tokens)
│   │   └── config.js        # Environment config
│   ├── dashboard/           # React dashboard (Vite)
│   │   ├── App.jsx          # Connect + Field Mapping pages
│   │   ├── main.jsx
│   │   └── styles.css
│   └── site/
│       └── form-handler.js  # Wix site-side form submission helper
├── my-custom-app/           # Wix CLI app (embeds dashboard into Wix panel)
├── data/                    # Runtime data (gitignored — created automatically)
│   ├── tokens.json          # Encrypted OAuth tokens per instance
│   ├── mappings.json        # Field mapping rules per instance
│   └── contact-ids.json     # Wix ↔ HubSpot contact ID index
├── docs/
│   └── FORM_INTEGRATION.md
├── .env.example
├── API_PLAN.md
├── SETUP.md
└── TESTING.md
```

---

## License

MIT

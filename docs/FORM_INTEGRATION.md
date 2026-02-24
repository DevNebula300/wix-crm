# Form integration (Wix form → HubSpot)

## Option 1: Wix form submits to your backend

1. **Backend endpoint**: `POST /api/form-submit`

2. **Body** (JSON):
   - `instanceId` (string): Your Wix app instance ID (from dashboard or app settings).
   - `formFields` (array): `[{ "id": "fieldName", "value": "value" }]` (e.g. email, firstname, lastname).
   - `utm` (object, optional): `{ "utm_source": "", "utm_medium": "", "utm_campaign": "", "utm_term": "", "utm_content": "" }`.
   - `pageUrl` (string, optional): Current page URL.
   - `referrer` (string, optional): Document referrer.
   - `timestamp` (string, optional): ISO timestamp.

3. **Example** (from site or Wix form custom code):

```javascript
fetch('https://your-backend.com/api/form-submit', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    instanceId: 'YOUR_INSTANCE_ID',
    formFields: [
      { id: 'email', value: 'user@example.com' },
      { id: 'firstname', value: 'Jane' },
      { id: 'lastname', value: 'Doe' }
    ],
    utm: {
      utm_source: new URLSearchParams(window.location.search).get('utm_source') || '',
      utm_medium: new URLSearchParams(window.location.search).get('utm_medium') || '',
      utm_campaign: new URLSearchParams(window.location.search).get('utm_campaign') || ''
    },
    pageUrl: window.location.href,
    referrer: document.referrer || '',
    timestamp: new Date().toISOString()
  })
}).then(r => r.json()).then(console.log);
```

4. **Attribution in HubSpot**: UTM and page/referrer are stored on the contact (e.g. `hs_analytics_source`, `hs_analytics_medium`, etc.) so you can see attribution in HubSpot.

## Option 2: Use the provided script (site)

Include `src/site/form-handler.js` on your page and call:

- `wixHubSpotFormSubmit(apiBase, instanceId, formFields)` — send form data + UTM to backend.
- `wixHubSpotAttachForm(formElement, apiBase, instanceId, options)` — attach to a form so submit sends to HubSpot (with optional `onSuccess`, `onError`, `submitAfter`).

UTM is read from the current URL query string automatically.

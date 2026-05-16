# AI Catalog Creator Site

Static coming-soon page for validating demand before turning the desktop app into a packaged product or hosted subscription.

## Preview locally

Open `site/index.html` in a browser, or serve the folder with any static host.

## Signup collection

The page posts signups to the Vercel function at `/api/signup`. It also stores test signups in browser `localStorage` so local previews do not lose submissions while you are editing.

The endpoint receives:

```json
{
  "email": "buyer@example.com",
  "source": "signup-form",
  "page": "https://example.com/"
}
```

Set these Vercel environment variables before production signups:

```txt
RESEND_API_KEY=...
SIGNUP_NOTIFY_TO=leads@catalogcreator.art
SIGNUP_FROM=Catalog Creator <hello@catalogcreator.art>
SITE_URL=https://www.catalogcreator.art
```

`SIGNUP_NOTIFY_TO` can be any address on the catch-all forward, such as `leads@catalogcreator.art` or `hello@catalogcreator.art`.

`SIGNUP_FROM` should use a sender on the verified Resend domain. The signup endpoint sends a welcome email to the subscriber from `site/welcome-email.html`, then sends an internal lead notification to `SIGNUP_NOTIFY_TO`.

Alternative low-friction endpoint options:

- ConvertKit, Mailchimp, Beehiiv, or Buttondown form endpoint
- Netlify Forms or Vercel Serverless Function
- Airtable/Google Sheets webhook through Zapier or Make
- Supabase table with a tiny API route

## Analytics

The page emits events through:

- `window.gtag` if Google Analytics is installed
- `window.plausible` if Plausible is installed
- `window.dataLayer` for Tag Manager-style tools
- local `aicc_analytics_events` storage for local testing

Tracked events:

- `page_view`
- `nav_workflow`
- `nav_product`
- `nav_contact`
- `signup_submit`
- `signup_success`
- `signup_error`

## Optimization loop

Watch these first:

- Visitor to signup conversion
- CTA click rate
- Source or campaign that brings signups
- Replies to the welcome email asking what marketplace they sell on
- Number of users with 100+ assets waiting to be listed

The sharpest validation signal is not traffic. It is a seller saying, "I have a folder of products right now, can this process them?"

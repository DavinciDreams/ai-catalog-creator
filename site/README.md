# AI Catalog Creator Site

Static coming-soon page for validating demand before turning the desktop app into a packaged product or hosted subscription.

## Preview locally

Open `site/index.html` in a browser, or serve the folder with any static host.

## Signup collection

The page stores test signups in browser `localStorage` so the form works during local preview.

Before launch, set a real endpoint on the form:

```html
<form class="signup" id="signup-form" data-signup-endpoint="https://your-endpoint.example.com/signup">
```

The endpoint receives:

```json
{
  "email": "buyer@example.com",
  "source": "coming-soon",
  "page": "https://example.com/"
}
```

Good low-friction endpoint options:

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

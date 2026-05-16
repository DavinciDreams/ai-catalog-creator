const fs = require('node:fs');
const path = require('node:path');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#39;';
      default:
        return char;
    }
  });
}

function buildWelcomeEmail({ siteUrl, notifyTo }) {
  const templatePath = path.join(process.cwd(), 'site', 'welcome-email.html');
  const fallback = `
    <h1>Welcome to Catalog Creator</h1>
    <p>Thanks for signing up. You're on the early access list.</p>
    <p>Visit ${escapeHtml(siteUrl)} for updates.</p>
  `;
  const template = fs.existsSync(templatePath) ? fs.readFileSync(templatePath, 'utf8') : fallback;
  const unsubscribeUrl = `mailto:${notifyTo}?subject=Unsubscribe%20Catalog%20Creator`;
  return template
    .replaceAll('https://catalogcreator.app', siteUrl)
    .replaceAll('catalogcreator.app', siteUrl.replace(/^https?:\/\//, ''))
    .replaceAll('{{unsubscribe_url}}', unsubscribeUrl);
}

function getSenderAddress() {
  const configured = String(process.env.SIGNUP_FROM || '').trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(configured)) return configured;
  if (/^[^<>]+<[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+>$/.test(configured)) return configured;
  return 'Catalog Creator <hello@catalogcreator.art>';
}

async function sendResendEmail(apiKey, payload) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (response.ok) return { ok: true };

  const detail = await response.text();
  let providerMessage = '';
  try {
    providerMessage = JSON.parse(detail).message || '';
  } catch {}
  return { ok: false, detail, providerMessage };
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return json(res, 405, { ok: false, error: 'Method not allowed' });
  }

  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const source = String(req.body?.source ?? 'coming-soon').slice(0, 80);
  const page = String(req.body?.page ?? '').slice(0, 400);

  if (!EMAIL_RE.test(email)) {
    return json(res, 400, { ok: false, error: 'Enter a valid email address.' });
  }

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return json(res, 503, {
      ok: false,
      error: 'Signup email is not configured. Set RESEND_API_KEY in Vercel.',
    });
  }

  const notifyTo = process.env.SIGNUP_NOTIFY_TO || 'leads@catalogcreator.art';
  const from = getSenderAddress();
  const siteUrl = process.env.SITE_URL || 'https://www.catalogcreator.art';
  const submittedAt = new Date().toISOString();

  const welcome = await sendResendEmail(apiKey, {
    from,
    to: email,
    reply_to: notifyTo,
    subject: 'Welcome to Catalog Creator',
    html: buildWelcomeEmail({ siteUrl, notifyTo }),
    text: [
      'Welcome to Catalog Creator',
      '',
      "Thanks for signing up. You're now on the early access list.",
      `Visit ${siteUrl} for updates.`,
      '',
      `Reply to ${notifyTo} and tell us what assets you want to catalog first.`,
    ].join('\n'),
  });

  if (!welcome.ok) {
    return json(res, 502, {
      ok: false,
      error: welcome.providerMessage.includes('verify a domain')
        ? 'Signup email is connected, but the sending domain still needs to be verified.'
        : 'Welcome email could not be sent.',
      detail: welcome.detail.slice(0, 500),
    });
  }

  const notification = await sendResendEmail(apiKey, {
    from,
    to: notifyTo,
    reply_to: email,
    subject: `New Catalog Creator signup: ${email}`,
    html: `
        <h1>New Catalog Creator signup</h1>
        <p><strong>Email:</strong> ${escapeHtml(email)}</p>
        <p><strong>Source:</strong> ${escapeHtml(source)}</p>
        <p><strong>Page:</strong> ${escapeHtml(page || 'unknown')}</p>
        <p><strong>Submitted:</strong> ${escapeHtml(submittedAt)}</p>
      `,
    text: [
      'New Catalog Creator signup',
      `Email: ${email}`,
      `Source: ${source}`,
      `Page: ${page || 'unknown'}`,
      `Submitted: ${submittedAt}`,
    ].join('\n'),
  });

  if (!notification.ok) {
    return json(res, 502, {
      ok: false,
      error: notification.providerMessage.includes('verify a domain')
        ? 'Signup email is connected, but the sending domain still needs to be verified.'
        : 'Signup notification could not be sent.',
      detail: notification.detail.slice(0, 500),
    });
  }

  return json(res, 200, { ok: true });
};

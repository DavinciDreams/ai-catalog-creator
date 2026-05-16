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

  const to = process.env.SIGNUP_NOTIFY_TO || 'leads@catalogcreator.art';
  const from = process.env.SIGNUP_FROM || 'Catalog Creator <onboarding@resend.dev>';
  const submittedAt = new Date().toISOString();

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to,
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
    }),
  });

  if (!response.ok) {
    const detail = await response.text();
    let providerMessage = '';
    try {
      providerMessage = JSON.parse(detail).message || '';
    } catch {}
    return json(res, 502, {
      ok: false,
      error: providerMessage.includes('verify a domain')
        ? 'Signup email is connected, but the sending domain still needs to be verified.'
        : 'Signup email could not be sent.',
      detail: detail.slice(0, 500),
    });
  }

  return json(res, 200, { ok: true });
};

/**
 * Provider error bodies, made readable.
 *
 * Provider APIs answer errors in JSON. When the body is an HTML page instead,
 * the API itself was never reached: a proxy, firewall, web filter, CDN
 * challenge or gateway between this server and the provider answered with its
 * own page. Pasting that page into the error message shows the user a wall of
 * markup and blames the API key, so it is replaced with what actually happened.
 */

const HTML_BODY = /<(!doctype|html|head|body|script|title|style)[\s>]/i;

/** True when an error body (or an error message quoting one) is an HTML page. */
export function isHtmlBody(text: string): boolean {
  return HTML_BODY.test(text);
}

/** The page's <title>, if it has a short readable one (e.g. "502 Bad Gateway"). */
function pageTitle(html: string): string {
  const m = html.match(/<title[^>]*>([^<]{1,120})<\/title>/i);
  return m ? m[1].replace(/\s+/g, ' ').trim() : '';
}

function blockedText(label: string, status: number | undefined, html: string): string {
  const title = pageTitle(html);
  return (
    `${label} was not reached${status ? ` (${status})` : ''}: a proxy, firewall, web filter or gateway ` +
    `answered with its own web page${title ? ` ("${title}")` : ''} instead of the provider's API. ` +
    `This is a network problem, not an API key problem.`
  );
}

/**
 * The error to throw for a failed provider HTTP call. `prefix` is the usual
 * message start, e.g. "Gemini API error"; JSON and text bodies are kept
 * (trimmed), HTML pages are summarised.
 */
export function providerHttpError(prefix: string, status: number, body: string): Error & { status: number } {
  const label = prefix.replace(/\s+(api\s+)?error$/i, '');
  const message = isHtmlBody(body)
    ? blockedText(label, status, body)
    : `${prefix} (${status}): ${body.length > 1000 ? `${body.slice(0, 1000)}…` : body}`;
  return Object.assign(new Error(message), { status });
}

/**
 * Rewrites an error thrown by a provider SDK (e.g. the openai client, which
 * quotes a non-JSON body verbatim in its message) when that body was an HTML
 * page. Other errors are returned unchanged.
 */
export function cleanProviderError(providerId: string, err: unknown): unknown {
  const message = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (!message || !isHtmlBody(message)) return err;
  const status = (err as { status?: number })?.status;
  const clean = Object.assign(new Error(blockedText(`Provider "${providerId}"`, status, message)), { status });
  return clean;
}

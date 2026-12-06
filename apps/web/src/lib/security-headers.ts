export const cspNonceHeader = "x-texfolia-csp-nonce";

// API routes and server functions answer with JSON, files and PDFs, never a
// page, so they need no script nonce.
const dataPaths = ["/api/", "/_serverFn/"];

/**
 * Whether the router may render a page for this request, which then needs a
 * fresh nonce in `cspNonceHeader`. A client-supplied nonce header always
 * counts, so the caller replaces it.
 */
export function needsCspNonce(request: Request) {
  if (request.headers.has(cspNonceHeader)) return true;
  // The path starts after the scheme's "//" and the host.
  const path = request.url.slice(request.url.indexOf("/", 8));
  return !dataPaths.some((prefix) => path.startsWith(prefix));
}

export function createCspNonce() {
  return btoa(
    String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))),
  );
}

function contentSecurityPolicy(url: string, nonce: string | undefined) {
  const websocket = new URL(url);
  websocket.protocol = websocket.protocol === "https:" ? "wss:" : "ws:";
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'self'",
    `script-src 'self'${nonce ? ` 'nonce-${nonce}'` : ""} 'wasm-unsafe-eval' https://challenges.cloudflare.com`,
    "script-src-attr 'none'",
    // CodeMirror, dockview, React, and user themes generate styles at runtime.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: blob:",
    `connect-src 'self' ${websocket.origin} blob:`,
    "worker-src 'self' blob:",
    "frame-src https://challenges.cloudflare.com",
    "form-action 'self'",
  ].join("; ");
}

// Responses other than pages get the same policy without a nonce. It depends
// only on the origin, which is the same for nearly every request.
let dataPolicy: { origin: string; policy: string } | undefined;

function dataContentSecurityPolicy(url: string) {
  const origin = url.slice(0, url.indexOf("/", 8));
  if (dataPolicy?.origin !== origin)
    dataPolicy = { origin, policy: contentSecurityPolicy(url, undefined) };
  return dataPolicy.policy;
}

export function withSecurityHeaders({
  response,
  nonce,
  url,
  development = false,
}: {
  response: Response;
  /** The nonce the page was rendered with; absent for data requests. */
  nonce?: string;
  url: string;
  development?: boolean;
}) {
  // Leave the Workers WebSocket upgrade and its socket attached to the response.
  if (response.status === 101) return response;

  const secure = (headers: Headers) => {
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("X-Frame-Options", "SAMEORIGIN");
    if (!headers.has("Referrer-Policy"))
      headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    // Vite's refresh preamble uses inline scripts without a nonce in development.
    if (development) return;
    // Browsers ignore this over plain HTTP, so local production builds still work.
    headers.set(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains",
    );
    headers.set(
      "Content-Security-Policy",
      headers.get("Content-Type")?.startsWith("text/html")
        ? // A page that a data path rendered anyway has no nonce to allow.
          contentSecurityPolicy(url, nonce)
        : dataContentSecurityPolicy(url),
    );
  };
  // Most responses are built by the app and can change their own headers.
  // Ones passed through from fetch() are immutable and need a copy.
  try {
    secure(response.headers);
    return response;
  } catch {
    const copy = new Response(response.body, response);
    secure(copy.headers);
    return copy;
  }
}

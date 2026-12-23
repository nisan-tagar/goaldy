// The OpenAPI document the reference is built from, served as /goaldy/docs/openapi.json: the SDK's,
// with the internal wording scripts/scrub-openapi.mjs takes out.
import doc from '../generated/openapi.json';

export const prerender = true;

export function GET() {
  return new Response(JSON.stringify(doc, null, 2), { headers: { 'Content-Type': 'application/json' } });
}

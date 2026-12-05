import { buildApiCatalog } from '../../lib/openapi.mjs';

export function GET() {
  return new Response(JSON.stringify(buildApiCatalog(), null, 2), {
    headers: {
      'Content-Type': 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"',
    },
  });
}

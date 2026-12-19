import { createEnvironment } from '../../../src/environment.js';
import service from '../../../src/worker.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

let environment;
async function handle(request) {
  const headers = new Headers(request.headers);
  headers.delete('oai-authenticated-user-id');
  headers.delete('oai-authenticated-user-email');
  environment ??= createEnvironment().catch((error) => {
    environment = undefined;
    throw error;
  });
  try {
    return await service.fetch(new Request(request, { headers }), await environment);
  } catch {
    return Response.json({ error: 'The service is temporarily unavailable.' }, { status: 503 });
  }
}

export { handle as GET, handle as POST };

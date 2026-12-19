import { hasModeratorSession, moderatorAuthentication, moderatorEnabled } from '../../../src/moderator-session.mjs';
import { createEnvironment } from '../../../src/environment.js';
import service from '../../../src/worker.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

let environment;
async function handle(request) {
  const path = new URL(request.url).pathname;
  if (path === '/api/moderator/sign-in' || path === '/api/moderator/sign-out') {
    return moderatorAuthentication(request, path.endsWith('/sign-out'));
  }
  const headers = new Headers(request.headers);
  headers.delete('oai-authenticated-user-id');
  headers.delete('oai-authenticated-user-email');
  if (hasModeratorSession(request)) headers.set('oai-authenticated-user-id', 'web-moderator');
  environment ??= createEnvironment().catch((error) => {
    environment = undefined;
    throw error;
  });
  try {
    return await service.fetch(new Request(request, { headers }), { ...await environment, MODERATOR_IDS: 'web-moderator', MODERATOR_SIGN_IN: moderatorEnabled() });
  } catch {
    return Response.json({ error: 'The service is temporarily unavailable.' }, { status: 503 });
  }
}

export { handle as GET, handle as POST };

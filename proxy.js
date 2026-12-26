// Next.js runs this file before the routes that `matcher` names. Next 16 calls
// it `proxy`; earlier versions called it `middleware`.
import { refuseRequest } from './lib/auth/requestSource.js';

export const config = { matcher: '/api/:path*' };

export function proxy(request) {
  const refusal = refuseRequest(request.method, request.headers);
  if (refusal) return Response.json({ error: refusal.error }, { status: refusal.status });
}

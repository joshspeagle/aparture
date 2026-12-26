// The models that the user names in .env.local, for the menus in Settings. The
// reply holds their ids, never the address or a key.

import { checkAccessPassword } from '../../lib/auth/checkAccessPassword.js';
import { decodePasswordHeader } from '../../lib/auth/passwordHeader.js';
import { listSetting } from '../../lib/llm/ownServer.js';

export default function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const password = decodePasswordHeader(req.headers?.['x-aparture-password']);
  if (!checkAccessPassword(password)) return res.status(401).json({ error: 'Invalid password' });

  const { APARTURE_LLM_MODELS, APARTURE_OPENROUTER_MODELS } = process.env;
  return res.status(200).json({
    models: [
      ...listSetting(APARTURE_LLM_MODELS).map((name) => `own-server/${name}`),
      ...listSetting(APARTURE_OPENROUTER_MODELS).map((name) => `openrouter/${name}`),
    ],
  });
}

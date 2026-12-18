// Vercel adapter for the existing streaming chat handler. Cloudflare deployment stays available for rollback.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { onRequestPost } from '../functions/api/chat';

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'POST') {
      return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } });
    }
    try {
      return await onRequestPost({
        request,
        env: {
          ROAR_API_KEY: process.env.ROAR_API_KEY || '',
          ROAR_BASE_URL: process.env.ROAR_BASE_URL,
          CHAT_MODEL: process.env.CHAT_MODEL,
          // Use this deployment's generated facts, not a client-controlled host.
          ASSETS: {
            fetch: async () => new Response(await readFile(join(process.cwd(), 'dist', 'knowledge.json'), 'utf8'), {
              headers: { 'content-type': 'application/json' },
            }),
          },
        },
      });
    } catch (error) {
      console.error('Chat handler failed', error instanceof Error ? error.name : 'UnknownError');
      return new Response('The AI guide is temporarily unavailable.', { status: 503 });
    }
  },
};

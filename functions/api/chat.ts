/**
 * Cloudflare Pages Function: POST /api/chat
 * Streams a Claude answer about Janakan, grounded only in /knowledge.json.
 *
 * Needs the secret ANTHROPIC_API_KEY (Cloudflare Pages > Settings > Variables and Secrets).
 * Nothing is stored: the conversation lives only in the visitor's browser tab.
 */
import Anthropic from '@anthropic-ai/sdk';

interface Env {
  ANTHROPIC_API_KEY: string;
  ASSETS: { fetch: (req: Request | string) => Promise<Response> };
}

type Msg = { role: 'user' | 'assistant'; content: string };

const MAX_TURNS = 12;
const MAX_CHARS = 1500;

let knowledgeCache: string | null = null;

async function knowledge(env: Env, url: string): Promise<string> {
  if (knowledgeCache) return knowledgeCache;
  const res = await env.ASSETS.fetch(new URL('/knowledge.json', url).toString());
  const data = (await res.json()) as { text: string };
  knowledgeCache = data.text;
  return knowledgeCache;
}

function systemPrompt(facts: string): string {
  return `You are the guide on janakan.xyz, the personal site of Janakan Mahendrarajah, a founder and operator from Sri Lanka. Visitors are founders, partners, clients, investors and recruiters exploring his companies.

Answer about Janakan in the third person, warmly and briefly: two to four short sentences unless the visitor asks for detail. Plain text, no markdown headings or tables.

Use only the facts below. If the answer is not in them, say you don't know that yet and suggest booking a call or emailing him. Never invent numbers, clients, dates or roles. If a visitor describes what they are building, say which of his companies or skills fits and invite them to book a call.

<facts>
${facts}
</facts>`;
}

export const onRequestPost = async ({ request, env }: { request: Request; env: Env }) => {
  if (!env.ANTHROPIC_API_KEY) {
    return new Response('The AI guide is not configured yet.', { status: 503 });
  }

  let messages: Msg[];
  try {
    const body = (await request.json()) as { messages?: Msg[] };
    messages = (body.messages ?? [])
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .slice(-MAX_TURNS)
      .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }));
  } catch {
    return new Response('Bad request', { status: 400 });
  }
  if (!messages.length || messages[0].role !== 'user') {
    // the API needs the first message to come from the user
    while (messages.length && messages[0].role !== 'user') messages.shift();
    if (!messages.length) return new Response('Bad request', { status: 400 });
  }

  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  const facts = await knowledge(env, request.url);

  const stream = client.beta.messages.stream({
    model: 'claude-opus-5-5',
    max_tokens: 4096,
    output_config: { effort: 'low' },
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: [{ type: 'text', text: systemPrompt(facts), cache_control: { type: 'ephemeral' } }],
    messages,
  });

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const event of stream) {
          if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
            controller.enqueue(encoder.encode(event.delta.text));
          }
        }
        const final = await stream.finalMessage();
        if (final.stop_reason === 'refusal') {
          controller.enqueue(encoder.encode("I can't help with that one. Ask me about Janakan's companies or how to work with him."));
        }
      } catch (err) {
        if (err instanceof Anthropic.RateLimitError) {
          controller.enqueue(encoder.encode('\n\nLots of visitors right now. Please try again in a minute.'));
        } else {
          controller.enqueue(encoder.encode('\n\nSomething went wrong on my side. You can always email hello@janakan.xyz.'));
        }
      } finally {
        controller.close();
      }
    },
  });

  return new Response(body, {
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
};

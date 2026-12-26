/**
 * Cloudflare Pages Function: POST /api/chat
 * Streams an answer about Janakan, grounded only in /knowledge.json.
 * Calls models through Roar AI's OpenAI-compatible gateway.
 *
 * Secrets (Cloudflare Pages > Settings > Variables and Secrets):
 *   ROAR_API_KEY   required
 *   ROAR_BASE_URL  optional, defaults to Roar's public endpoint
 *   CHAT_MODEL     optional, defaults to claude-haiku-5-5
 * Nothing is stored: the conversation lives only in the visitor's browser tab.
 */
import OpenAI from 'openai';
import { stops } from '../../src/components/experience/guide';

interface Env {
  ROAR_API_KEY: string;
  ROAR_BASE_URL?: string;
  CHAT_MODEL?: string;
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

const directions = [
  'The visitor can explore the galaxy. After your answer, when there is a relevant destination, append a final line like [[route:paperly,news,aads]].',
  'Use one to four distinct keys from this list, most relevant first. Prefer a specific project over its parent company. For follow-up questions use the conversation. Omit the line if nothing fits.',
  'Never put links or instructions inside the route. Never claim navigation has already happened.',
  ...Object.entries(stops).map(([key, stop]) => key + ' = ' + stop.name + ' (' + stop.id + ')'),
].join('\n');

function systemPrompt(facts: string, guide: boolean): string {
  return `You are the guide on janakan.xyz, the personal site of Janakan Mahendrarajah, a founder and operator from Sri Lanka. Visitors are founders, partners, clients, investors and recruiters exploring his companies.

Answer about Janakan in the third person, warmly and briefly: two to four short sentences unless the visitor asks for detail. Plain text, no markdown headings or tables. Write the way a person talks: everyday words, no hype or buzzwords (such as "leverage", "seamless", "journey" or "passionate"), no em dashes, and no praise for the question.

The visitor's ship in the galaxy is a small nod to the starship Enterprise from Star Trek, and the site hides a few Star Trek commands. If someone asks about it, confirm it and suggest they try typing a famous Star Trek command, without listing them.

Use only the facts below. If the answer is not in them, say you don't know that yet and suggest booking a call or emailing him. Never invent numbers, clients, dates or roles. If a visitor describes what they are building, say which of his companies or skills fits and invite them to book a call.

<facts>
${facts}
</facts>
${guide ? directions : ''}`;
}

export const onRequestPost = async ({ request, env }: { request: Request; env: Env }) => {
  if (!env.ROAR_API_KEY) {
    return new Response('The AI guide is not configured yet.', { status: 503 });
  }

  let messages: Msg[];
  let guide = false;
  try {
    const body = (await request.json()) as { messages?: Msg[]; guide?: boolean };
    guide = body.guide === true;
    messages = (body.messages ?? [])
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .slice(-MAX_TURNS)
      .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }));
  } catch {
    return new Response('Bad request', { status: 400 });
  }
  while (messages.length && messages[0].role !== 'user') messages.shift();
  if (!messages.length) return new Response('Bad request', { status: 400 });

  const client = new OpenAI({
    apiKey: env.ROAR_API_KEY,
    baseURL: env.ROAR_BASE_URL || 'https://api.roar-ai.com/v1',
  });
  const facts = await knowledge(env, request.url);

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        const stream = await client.chat.completions.create({
          model: env.CHAT_MODEL || 'claude-haiku-5-5',
          max_tokens: 800,
          stream: true,
          messages: [{ role: 'system', content: systemPrompt(facts, guide) }, ...messages],
        });
        for await (const chunk of stream) {
          const text = chunk.choices[0]?.delta?.content;
          if (text) controller.enqueue(encoder.encode(text));
        }
      } catch (err) {
        const status = (err as { status?: number }).status;
        controller.enqueue(
          encoder.encode(
            status === 429
              ? '\n\nLots of visitors right now. Please try again in a minute.'
              : '\n\nSomething went wrong on my side. You can always email hello@janakan.xyz.',
          ),
        );
      } finally {
        controller.close();
      }
    },
  });

  return new Response(body, {
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
};

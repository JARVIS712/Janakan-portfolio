import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { getCompanies, period } from '../lib/companies';
import site from '../data/site.json';

/**
 * Everything the "Ask" chat is allowed to know, built from the same content
 * files as the site. The Pages Function in functions/api/chat.ts reads this.
 */
export const GET: APIRoute = async () => {
  const companies = await getCompanies();
  const testimonials = await getCollection('testimonials');
  const perks = await getCollection('perks');

  const lines: string[] = [];
  lines.push(`# ${site.name}`);
  lines.push(site.positioning.summary);
  lines.push(`Now: ${site.now}`);
  lines.push(`Location: ${site.location}. Email: ${site.email}. Book a call: ${site.booking.url}`);
  lines.push(`LinkedIn: ${site.social.linkedin}. Instagram: ${site.social.instagram}`);
  lines.push('');
  lines.push('## Companies');
  for (const c of companies) {
    const d = c.data;
    lines.push(`### ${d.name} (${period(c)})`);
    lines.push(`Role: ${d.role}. Status: ${d.status}. Industry: ${d.industry}. Location: ${d.location}.`);
    if (d.website) lines.push(`Website: ${d.website}`);
    if (d.cofounders.length) lines.push(`Co-founders: ${d.cofounders.join(', ')}`);
    lines.push(`Summary: ${d.tagline}`);
    for (const p of d.planets) lines.push(`- ${p.area}: ${p.summary}`);
    for (const p of d.products) if (!p.summary.startsWith('TODO')) lines.push(`- Product ${p.name}: ${p.summary}`);
    for (const m of d.metrics) lines.push(`- Result: ${m.value} ${m.label}`);
    const body = c.body?.replace(/<!--[\s\S]*?-->/g, '').trim();
    if (body) lines.push(body);
    lines.push('');
  }
  lines.push('## Education');
  for (const e of site.education) lines.push(`- ${e.degree}, ${e.school}, ${e.years}`);
  lines.push('## Skills');
  for (const [k, v] of Object.entries(site.skills)) lines.push(`- ${k}: ${v.join(', ')}`);
  lines.push('## Teaching');
  for (const t of site.teaching) lines.push(`- ${t.label}: ${t.url}`);
  lines.push('## What people say');
  for (const t of testimonials) lines.push(`- ${t.data.name} (${t.data.title}): "${t.body?.trim()}"`);
  lines.push('## Perks (referral links Janakan shares)');
  for (const p of perks) lines.push(`- ${p.data.name}: ${p.data.benefit} ${p.data.url}`);

  return new Response(JSON.stringify({ text: lines.join('\n') }), {
    headers: { 'content-type': 'application/json' },
  });
};

/** Only these local destinations can be opened from an answer. Project names match the orbit labels. */
export const stops = {
  paperly: { id: 'paperly-academy', name: 'Paperly', project: 'Past-paper marking' },
  languages: { id: 'paperly-academy', name: 'Paperly languages', project: 'Languages' },
  beta: { id: 'paperly-academy', name: 'Paperly beta', project: 'Beta launch' },
  news: { id: 'aama', name: 'AAMA News', project: 'AAMA News' },
  politics: { id: 'aama', name: 'AAMA Politics', project: 'AAMA Politics' },
  aads: { id: 'aama', name: 'AADS', project: 'AADS' },
  talks: { id: 'aama', name: 'Janakan Talks', project: 'Janakan Talks' },
  german: { id: 'ravana-industries', name: 'German.lk', project: 'German.lk' },
  canadian: { id: 'ravana-industries', name: 'Canadian.lk', project: 'Canadian.lk' },
  vettri: { id: 'ravana-industries', name: 'Vettri', project: 'Vettri' },
  superapp: { id: 'we-are-designers', name: 'SuperApp', project: 'SuperApp GDS' },
  operations: { id: 'we-are-designers', name: 'WAD operations', project: 'Operations' },
  sales: { id: 'we-are-designers', name: 'Business development', project: 'Business development' },
  partnerships: { id: 'we-are-designers', name: 'Partnerships', project: 'Partnerships' },
  people: { id: 'we-are-designers', name: 'Team leadership', project: 'People' },
  aama: { id: 'aama', name: 'AAMA' },
  ravana: { id: 'ravana-industries', name: 'Ravana Industries' },
  wad: { id: 'we-are-designers', name: 'We Are Designers' },
  janakan: { id: 'janakan', name: 'Janakan' },
  career: { id: 'learned', name: 'Early career' },
  testimonials: { id: 'testimonials', name: 'Testimonials' },
  perks: { id: 'perks', name: 'Perks' },
  now: { id: 'now', name: 'Current work' },
  contact: { id: 'you', name: 'Contact' },
};

type Key = keyof typeof stops;
export type Route = { title: string; keys: Key[] };
export const routes: Route[] = [
  { title: 'AI products', keys: ['paperly', 'news', 'aads'] },
  { title: 'Design', keys: ['superapp', 'vettri', 'languages'] },
  { title: 'Leadership', keys: ['operations', 'aama', 'ravana', 'paperly'] },
];

function itinerary(keys: string[]): Route | null {
  const valid = [...new Set(keys)].filter((key): key is Key => Object.hasOwn(stops, key)).slice(0, 4);
  if (!valid.length) return null;
  return { title: valid.length === 1 ? stops[valid[0]].name : 'Your tour', keys: valid };
}

// Common spoken names work immediately, including when the model is unavailable.
const aliases: [RegExp, Key][] = [
  [/\b(?:aads|aadhi digital|zoho|erpnext|automation)\b/, 'aads'],
  [/\b(?:news|journalism)\b/, 'news'], [/\bpolitics\b/, 'politics'], [/\b(?:talks|podcast)\b/, 'talks'],
  [/\b(?:german|germany|ausbildung)\b/, 'german'], [/\b(?:canadian|canada)\b/, 'canadian'],
  [/\b(?:vet+ri|panchangam)\b/, 'vettri'], [/\b(?:super ?app|gds|design systems?)\b/, 'superapp'],
  [/\b(?:beta|waitlist)\b/, 'beta'], [/\b(?:languages|trilingual feedback)\b/, 'languages'],
  [/\b(?:paperly|paper ly|exam marking|past papers?|edtech)\b/, 'paperly'],
  [/\boperations\b/, 'operations'], [/\b(?:sales|business development)\b/, 'sales'],
  [/\bpartnerships\b/, 'partnerships'], [/\bteam leadership\b/, 'people'],
  [/\bperks\b/, 'perks'], [/\bcareer\b/, 'career'], [/\b(?:current work|working on now|what s new)\b/, 'now'],
  [/\b(?:we are designers|wad)\b/, 'wad'], [/\b(?:aama|aadhi media)\b/, 'aama'],
  [/\bravana\b/, 'ravana'], [/\b(?:contact|book a call|email|get in touch)\b/, 'contact'],
  [/\b(?:testimonials|references|what people say)\b/, 'testimonials'],
];

export function localRoute(query: string): Route | null {
  const text = query.toLowerCase().replace(/[^\da-z]+/g, ' ').trim();
  const matches = aliases.map(([pattern, key]) => ({ at: text.search(pattern), key }))
    .filter(m => m.at >= 0).sort((a, b) => a.at - b.at);
  if (matches.length) {
    // A spoken company name often introduces a specific project (e.g. Paperly languages).
    if (matches.some(m => m.key === 'beta' || m.key === 'languages')) return itinerary(matches.filter(m => m.key !== 'paperly').map(m => m.key));
    const specific = matches.filter(m => 'project' in stops[m.key]);
    const keys = matches.filter(({key}) => 'project' in stops[key] ||
      !specific.some(m => stops[m.key].id === stops[key].id)).map(m => m.key);
    return itinerary(keys);
  }
  if (/\b(?:ai|artificial intelligence|machine learning)\b/.test(text)) return routes[0];
  if (/\b(?:design|designs|ux|ui|interfaces)\b/.test(text)) return routes[1];
  if (/\b(?:leadership|founder|companies|ventures|businesses)\b/.test(text)) return routes[2];
  if (/\bto now$/.test(text)) return itinerary(['now']);
  if (/\bjanakan$/.test(text)) return itinerary(['janakan']);
  return null;
}

export const travelRequest = /^(?:(?:can|could|would) you\s+)?(?:please\s+)?(?:show me|take me|fly|go to|open|visit|explore|guide me|walk me through|navigate to)\b/i;

// Keep control data out of streamed text, even when the opening brackets arrive separately.
export function readGuide(raw: string) {
  const start = raw.indexOf('[[');
  const text = start < 0 ? raw.replace(/\[$/, '') : raw.slice(0, start).trimEnd();
  const match = raw.match(/\[\[route:([a-z, ]{1,120})\]\]\s*$/i);
  return { text, route: match ? itinerary(match[1].toLowerCase().split(',').map(k => k.trim())) : null };
}

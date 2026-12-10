import { getCollection, type CollectionEntry } from 'astro:content';

export type Company = CollectionEntry<'companies'>;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatYM(ym: string | null | undefined): string {
  if (!ym) return '';
  const [y, m] = ym.split('-');
  return m ? `${MONTHS[Number(m) - 1]} ${y}` : y;
}

export function period(c: Company): string {
  const { start, end, status } = c.data;
  const s = start ? start.slice(0, 4) : '';
  if (status === 'active' || status === 'building') return s ? `${s} – now` : 'Now';
  const e = end ? end.slice(0, 4) : '';
  if (!s) return e;
  return s === e ? s : `${s} – ${e}`;
}

/** A website address as people say it: "aama.lk", not "https://www.aama.lk/". */
export function siteHost(url: string): string {
  return new URL(url).hostname.replace(/^www\./, '');
}

export const kindLabel: Record<Company['data']['kind'], string> = {
  leadership: 'Operator',
  venture: 'Founder',
  career: 'Builder',
  community: 'First light',
};

const kindOrder = { leadership: 0, venture: 1, career: 2, community: 3 } as const;

/** Core first, then ventures, then career newest → oldest, then community. */
export async function getCompanies(): Promise<Company[]> {
  const all = await getCollection('companies');
  return all.sort((a, b) => {
    if (a.data.core !== b.data.core) return a.data.core ? -1 : 1;
    const k = kindOrder[a.data.kind] - kindOrder[b.data.kind];
    if (k) return k;
    if (b.data.magnitude !== a.data.magnitude) return b.data.magnitude - a.data.magnitude;
    return (b.data.start ?? '9999').localeCompare(a.data.start ?? '9999');
  });
}

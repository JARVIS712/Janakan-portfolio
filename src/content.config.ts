import { defineCollection } from 'astro:content';
import { glob, file } from 'astro/loaders';
import { z } from 'astro/zod';

const yearMonth = z.string().regex(/^\d{4}(-\d{2})?$/).nullable();

const companies = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/companies' }),
  schema: z.object({
    name: z.string(),
    legalName: z.string().optional(),
    kind: z.enum(['leadership', 'venture', 'career', 'community']),
    core: z.boolean().default(false),
    tagline: z.string(),
    role: z.string(),
    cofounders: z.array(z.string()).default([]),
    start: yearMonth,
    end: yearMonth,
    status: z.enum(['active', 'building', 'past', 'acquired', 'exited', 'closed', 'advisor']),
    industry: z.string(),
    location: z.string(),
    website: z.string().url().nullable().optional(),
    starColor: z.string().default('#DCE6FF'),
    magnitude: z.number().min(1).max(5).default(2),
    skills: z.array(z.string()).default([]),
    products: z
      .array(z.object({ name: z.string(), url: z.string().url().nullable(), summary: z.string() }))
      .default([]),
    planets: z.array(z.object({ area: z.string(), summary: z.string() })).default([]),
    metrics: z.array(z.object({ label: z.string(), value: z.string() })).default([]),
    milestones: z.array(z.object({ date: yearMonth, text: z.string() })).default([]),
    links: z.array(z.object({ label: z.string(), url: z.string().url() })).default([]),
    featured: z.boolean().default(false),
    todo: z.array(z.string()).default([]),
  }),
});

const testimonials = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/testimonials' }),
  schema: z.object({
    name: z.string(),
    title: z.string(),
    company: z.string().nullable(),
  }),
});

const perks = defineCollection({
  loader: file('./src/data/perks.json'),
  schema: z.object({
    name: z.string(),
    url: z.string().url(),
    category: z.string(),
    benefit: z.string(),
    note: z.string().optional(),
  }),
});

export const collections = { companies, testimonials, perks };

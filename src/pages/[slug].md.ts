export const prerender = false;
import type { APIRoute } from 'astro';
import { GUIDE_MD_MAP } from '../data/guidesMarkdown';

const BASE = 'https://aidacamp.ru';

export const GET: APIRoute = ({ params }) => {
  const slug = params.slug ?? '';
  const entry = GUIDE_MD_MAP.get(slug);

  if (!entry) {
    return new Response('Not found', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=UTF-8' },
    });
  }

  const body = `${entry.render().trim()}

Source: ${BASE}/${entry.slug}/
`;

  return new Response(body, {
    headers: {
      'Content-Type': 'text/markdown; charset=UTF-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
};

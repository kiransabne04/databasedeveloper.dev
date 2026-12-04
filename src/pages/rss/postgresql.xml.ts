import type { APIRoute } from 'astro';
import { postgresqlFeed } from '../../lib/postgresql-feed';

export const GET: APIRoute = () => postgresqlFeed('/rss/postgresql.xml');

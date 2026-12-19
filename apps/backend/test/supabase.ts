/** A stand-in for Supabase Storage, for tests. */
/** A bucket in memory that answers the way Supabase Storage's HTTP interface does. */
export function fakeSupabase(options: { failFirst?: number; bucketExists?: boolean } = {}) {
  const objects = new Map<string, Buffer>();
  const seen: { method: string; path: string; headers: Headers }[] = [];
  let failures = options.failFirst ?? 0;
  const answer = (input: Parameters<typeof fetch>[0], init?: RequestInit): Response => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
    );
    const method = init?.method ?? 'GET';
    const headers = new Headers(init?.headers);
    seen.push({ method, path: url.pathname, headers });
    if (failures > 0 && !url.pathname.endsWith('/bucket')) {
      failures--;
      return new Response('down', { status: 503 });
    }
    if (url.pathname === '/storage/v1/bucket') {
      return options.bucketExists === true
        ? new Response(JSON.stringify({ message: 'The resource already exists' }), { status: 409 })
        : new Response('{}', { status: 200 });
    }
    const key = decodeURIComponent(url.pathname.replace('/storage/v1/object/synqroy/', ''));
    if (method === 'POST' || method === 'PUT') {
      if (method === 'POST' && objects.has(key) && headers.get('x-upsert') !== 'true') {
        return new Response('{"error":"Duplicate"}', { status: 400 });
      }
      objects.set(key, Buffer.from(init?.body as Uint8Array));
      return new Response('{}', { status: 200 });
    }
    if (method === 'GET') {
      const hit = objects.get(key);
      return hit === undefined
        ? new Response('{"error":"not_found"}', { status: 400 })
        : new Response(new Uint8Array(hit), { status: 200 });
    }
    if (method === 'DELETE') {
      objects.delete(key);
      return new Response('{}', { status: 200 });
    }
    return new Response('?', { status: 405 });
  };
  const fetchLike: typeof fetch = (input, init) => Promise.resolve(answer(input, init));
  return { fetch: fetchLike, objects, seen };
}

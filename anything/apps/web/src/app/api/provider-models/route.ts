import { NextResponse } from 'next/server';

const CATALOGS: Record<string, { url: string; auth: 'bearer' | 'google' }> = {
  openrouter: { url: 'https://openrouter.ai/api/v1/models', auth: 'bearer' },
  groq: { url: 'https://api.groq.com/openai/v1/models', auth: 'bearer' },
  'google-ai-studio': { url: 'https://generativelanguage.googleapis.com/v1beta/models', auth: 'google' },
  'nvidia-nim': { url: 'https://integrate.api.nvidia.com/v1/models', auth: 'bearer' },
  'novita-ai': { url: 'https://api.novita.ai/openai/v1/models', auth: 'bearer' },
};

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { provider?: string; apiKey?: string };
    const provider = typeof body.provider === 'string' ? body.provider : '';
    const catalog = CATALOGS[provider];
    if (!catalog) {
      return NextResponse.json({ error: 'Live model discovery is not available for this provider. Confirm the model ID in its provider dashboard.' }, { status: 400 });
    }

    const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
    if (!apiKey || apiKey.length > 512) {
      return NextResponse.json({ error: `Enter a valid ${provider} API key first.` }, { status: 400 });
    }

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (catalog.auth === 'google') headers['x-goog-api-key'] = apiKey;
    else headers.Authorization = `Bearer ${apiKey}`;

    const response = await fetch(catalog.url, {
      headers,
      signal: AbortSignal.timeout(15000),
      cache: 'no-store',
    });
    const raw = await response.text();
    if (!response.ok) {
      let message = `${provider} model catalog returned ${response.status}.`;
      try {
        const data = JSON.parse(raw);
        message = data?.error?.message || data?.message || message;
      } catch {
        // Keep the response generic; upstream error bodies may contain sensitive details.
      }
      return NextResponse.json({ error: message }, { status: response.status });
    }

    const data = JSON.parse(raw) as {
      data?: Array<{ id?: unknown }>;
      models?: Array<{ name?: unknown; supportedGenerationMethods?: unknown }>;
    };
    const discovered = provider === 'google-ai-studio'
      ? (Array.isArray(data.models) ? data.models : [])
          .filter((entry) => Array.isArray(entry.supportedGenerationMethods) && entry.supportedGenerationMethods.includes('generateContent'))
          .map((entry) => typeof entry.name === 'string' ? entry.name.replace(/^models\//, '') : '')
      : (Array.isArray(data.data) ? data.data : [])
          .map((entry) => typeof entry.id === 'string' ? entry.id : '');
    const models = [...new Set(discovered)]
      .filter((id) => id.length > 0 && id.length <= 200)
      .slice(0, 500)
      .map((id) => ({ id, name: id.split('/').pop() || id, capabilities: ['text', 'code'] }));

    if (!models.length) {
      return NextResponse.json({ error: `${provider} returned an empty model catalog.` }, { status: 502 });
    }

    return NextResponse.json({ models });
  } catch {
    return NextResponse.json({ error: 'Could not reach the provider model catalog. Try again shortly.' }, { status: 502 });
  }
}

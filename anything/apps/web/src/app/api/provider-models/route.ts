import { NextResponse } from 'next/server';

const NVIDIA_MODELS_URL = 'https://integrate.api.nvidia.com/v1/models';

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { provider?: string; apiKey?: string };
    if (body.provider !== 'nvidia-nim') {
      return NextResponse.json({ error: 'Live discovery is currently supported for NVIDIA NIM.' }, { status: 400 });
    }

    const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
    if (!apiKey || apiKey.length > 512) {
      return NextResponse.json({ error: 'Enter a valid NVIDIA API key first.' }, { status: 400 });
    }

    const response = await fetch(NVIDIA_MODELS_URL, {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(15000),
      cache: 'no-store',
    });
    const raw = await response.text();
    if (!response.ok) {
      let message = `NVIDIA model catalog returned ${response.status}.`;
      try {
        const data = JSON.parse(raw);
        message = data?.error?.message || data?.message || message;
      } catch {
        // Keep the response generic; upstream error bodies may contain sensitive details.
      }
      return NextResponse.json({ error: message }, { status: response.status });
    }

    const data = JSON.parse(raw) as { data?: Array<{ id?: unknown; object?: string }> };
    const models = (Array.isArray(data.data) ? data.data : [])
      .map((entry) => typeof entry.id === 'string' ? entry.id : '')
      .filter((id) => id.length > 0 && id.length <= 200)
      .slice(0, 500)
      .map((id) => ({ id, name: id.split('/').pop() || id, capabilities: ['text', 'code'] }));

    if (!models.length) {
      return NextResponse.json({ error: 'NVIDIA returned an empty model catalog.' }, { status: 502 });
    }

    return NextResponse.json({ models });
  } catch {
    return NextResponse.json({ error: 'Could not reach NVIDIA model catalog. Try again shortly.' }, { status: 502 });
  }
}

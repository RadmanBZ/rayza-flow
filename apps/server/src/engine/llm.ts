import { config } from '../config.js';
import { NodeError } from './types.js';

export interface LlmRequest {
  model: string;
  system?: string;
  prompt: string;
  json: boolean;
  apiKey?: string;
  signal?: AbortSignal;
}

export interface LlmResponse {
  text: string;
  json?: unknown;
  usage: { inputTokens: number; outputTokens: number };
  provider: string;
}

export interface LlmProvider {
  generate(req: LlmRequest): Promise<LlmResponse>;
}

/** Google Gemini over REST (no SDK, so retries and timeouts stay in the engine). */
export class GeminiProvider implements LlmProvider {
  constructor(private readonly defaultKey?: string) {}

  async generate(req: LlmRequest): Promise<LlmResponse> {
    const key = req.apiKey || this.defaultKey;
    if (!key) throw new NodeError('No Gemini API key configured', false, 'llm_no_key');
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(req.model)}:generateContent`;
    const res = await fetch(url, {
      method: 'POST',
      signal: req.signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        ...(req.system ? { systemInstruction: { parts: [{ text: req.system }] } } : {}),
        contents: [{ role: 'user', parts: [{ text: req.prompt }] }],
        generationConfig: {
          temperature: 0.2,
          ...(req.json ? { responseMimeType: 'application/json' } : {}),
        },
      }),
    });
    if (!res.ok) {
      const retryable = res.status === 429 || res.status >= 500;
      throw new NodeError(`Gemini returned ${res.status}`, retryable, 'llm_http', {
        status: res.status,
      });
    }
    const body = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    };
    const text = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    return {
      text,
      json: req.json ? parseJson(text) : undefined,
      usage: {
        inputTokens: body.usageMetadata?.promptTokenCount ?? 0,
        outputTokens: body.usageMetadata?.candidatesTokenCount ?? 0,
      },
      provider: 'gemini',
    };
  }
}

function parseJson(text: string): unknown {
  const cleaned = text.replace(/^```(?:json)?\s*|\s*```$/g, '');
  try {
    return JSON.parse(cleaned);
  } catch {
    throw new NodeError('Model did not return valid JSON', true, 'llm_bad_json', {
      text: text.slice(0, 500),
    });
  }
}

/**
 * Deterministic stand-in used in CI, tests and the offline demo. It reads the
 * prompt and returns plausible, stable output for the bundled templates.
 */
export class FakeProvider implements LlmProvider {
  async generate(req: LlmRequest): Promise<LlmResponse> {
    const p = `${req.system ?? ''}\n${req.prompt}`.toLowerCase();
    const tokens = Math.ceil(p.length / 4);
    let json: unknown;
    let text: string;
    if (req.json) {
      if (p.includes('tier')) {
        const hot = /(enterprise|budget: \d{4,}|urgent|asap|contract|rollout)/.test(p);
        const warm = /(pricing|demo|trial|quote)/.test(p);
        json = hot
          ? { tier: 'hot', reason: 'Clear budget and a near-term rollout.' }
          : warm
            ? { tier: 'warm', reason: 'Evaluating options; no budget stated yet.' }
            : { tier: 'cold', reason: 'General enquiry without buying signals.' };
      } else if (p.includes('summar')) {
        const body = req.prompt.split('\n').slice(1).join(' ').trim();
        const urgent = /(down|outage|urgent|asap|cannot|can't)/.test(p);
        json = {
          summary: body.length > 140 ? `${body.slice(0, 137)}...` : body || 'Empty ticket',
          sentiment: /(thank|great|love)/.test(p) ? 'positive' : urgent ? 'negative' : 'neutral',
          priority: urgent ? 'urgent' : 'normal',
        };
      } else {
        json = { result: 'ok', echo: req.prompt.slice(0, 120) };
      }
      text = JSON.stringify(json);
    } else {
      text = p.includes('reminder')
        ? 'Dear customer,\n\nA friendly reminder that a balance on your account is now past due. If payment is already on its way, please ignore this note. Otherwise we would be grateful for settlement this week.\n\nKind regards,\nAccounts team'
        : `Draft: ${req.prompt.slice(0, 200)}`;
    }
    return {
      text,
      json,
      usage: { inputTokens: tokens, outputTokens: Math.ceil(text.length / 4) },
      provider: 'fake',
    };
  }
}

export function createLlm(): LlmProvider {
  return config.LLM_PROVIDER === 'gemini'
    ? new GeminiProvider(config.GEMINI_API_KEY)
    : new FakeProvider();
}

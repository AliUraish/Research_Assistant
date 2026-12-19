import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createMistral } from '@ai-sdk/mistral';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

const defaults = {
  openai: 'gpt-4.1-mini',
  anthropic: 'claude-haiku-4-5-20251001',
  gemini: 'gemini-2.5-flash',
  openrouter: 'openai/gpt-4.1-mini',
  mistral: 'mistral-medium-latest',
  ollama: 'gemma3:4b',
};

type Provider = keyof typeof defaults;
const labels: Record<Provider, string> = { openai: 'OpenAI', anthropic: 'Anthropic', gemini: 'Gemini', openrouter: 'OpenRouter', mistral: 'Mistral', ollama: 'Ollama' };

/** Settings from the process environment, overridden by .env and then .env.local. The files are read on every call so edits apply without a restart. */
export async function readEnv(): Promise<Record<string, string | undefined>> {
  const files: Record<string, string>[] = [];
  for (const name of ['.env', '.env.local']) {
    try {
      files.push(parseEnv(await readFile(name, 'utf8')) as Record<string, string>);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  return Object.assign({ ...process.env }, ...files);
}

export async function modelConfig() {
  const env = await readEnv();
  const chosen = env.AI_PROVIDER?.trim().toLowerCase() || 'openai';
  const provider = Object.hasOwn(defaults, chosen) ? chosen as Provider : undefined;
  const model = env.AI_MODEL?.trim() || (provider ? defaults[provider] : '');
  const providerKey = { openai: env.OPENAI_API_KEY, anthropic: env.ANTHROPIC_API_KEY, gemini: env.GOOGLE_GENERATIVE_AI_API_KEY ?? env.GEMINI_API_KEY, openrouter: env.OPENROUTER_API_KEY, mistral: env.MISTRAL_API_KEY, ollama: undefined };
  const apiKey = (env.AI_API_KEY || (provider && providerKey[provider]) || '').trim();
  return {
    ready: Boolean(provider && (provider === 'ollama' || apiKey)),
    provider, label: provider ? labels[provider] : 'Unknown provider', model, apiKey,
    baseURL: env.AI_BASE_URL?.trim() || 'http://127.0.0.1:11434/v1',
  };
}

export function createModel(config: Awaited<ReturnType<typeof modelConfig>>) {
  const { provider, model, apiKey, baseURL } = config;
  switch (provider) {
    case 'openai': return createOpenAI({ apiKey }).responses(model);
    case 'anthropic': return createAnthropic({ apiKey })(model);
    case 'gemini': return createGoogleGenerativeAI({ apiKey })(model);
    case 'openrouter': return createOpenAICompatible({ name: provider, apiKey, baseURL: 'https://openrouter.ai/api/v1' }).chatModel(model);
    case 'mistral': return createMistral({ apiKey })(model);
    case 'ollama': return createOpenAICompatible({ name: provider, baseURL }).chatModel(model);
    default: throw new Error('Unknown model provider');
  }
}

const reasons = new Map<string, boolean>();

/** Whether a Mistral model thinks before answering. Asked once per model; an unanswered lookup counts as no. */
async function mistralReasons(config: Awaited<ReturnType<typeof modelConfig>>) {
  const known = reasons.get(config.model);
  if (known !== undefined) return known;
  try {
    const response = await fetch('https://api.mistral.ai/v1/models/' + encodeURIComponent(config.model), { headers: { Authorization: 'Bearer ' + config.apiKey }, signal: AbortSignal.timeout(8000) });
    if (!response.ok) return false;
    const reasoning = Boolean((await response.json() as { capabilities?: { reasoning?: boolean } }).capabilities?.reasoning);
    reasons.set(config.model, reasoning);
    return reasoning;
  } catch {
    return false;
  }
}

/**
 * Provider settings for one request. A reasoning model left to itself can spend its whole output
 * budget thinking, so extraction and brief answers ask for little thinking and detailed answers for a moderate amount.
 */
export async function requestOptions(config: Awaited<ReturnType<typeof modelConfig>>, task: 'answer' | 'brief' | 'extract'): Promise<Record<string, Record<string, string | boolean>> | undefined> {
  if (config.provider === 'openai') return { openai: { store: false } };
  if (config.provider === 'mistral' && await mistralReasons(config)) return { mistral: { reasoningEffort: task === 'answer' ? 'medium' : 'low' } };
  return undefined;
}

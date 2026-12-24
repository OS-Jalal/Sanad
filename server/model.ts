/** Any server that speaks the common chat completions format: Ollama, llama.cpp, vLLM and hosted services. */
import type { Model } from '../core/answer.ts';

export function chatModel(url: string, name: string, key?: string): Model {
  const address = `${url.replace(/\/+$/, '')}/chat/completions`;
  return {
    name,
    async complete(system, user) {
      const response = await fetch(address, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(key && { Authorization: `Bearer ${key}` }) },
        body: JSON.stringify({ model: name, temperature: 0, stream: false, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
        signal: AbortSignal.timeout(180_000),
        redirect: 'error',
      });
      if (!response.ok) throw new Error(`The model server answered ${response.status}`);
      const data = await response.json() as { choices?: { message?: { content?: unknown } }[] };
      const content = data.choices?.[0]?.message?.content;
      if (typeof content !== 'string') throw new Error('The model server sent an unexpected answer');
      return content;
    },
  };
}

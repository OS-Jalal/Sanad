/** Any server with the common embeddings format: Ollama, llama.cpp, vLLM and hosted services. */
export function embedder(url: string, name: string, key?: string) {
  const address = `${url.replace(/\/+$/, '')}/embeddings`;
  return {
    name,
    async embed(texts: string[]): Promise<number[][]> {
      const response = await fetch(address, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(key && { Authorization: `Bearer ${key}` }) },
        body: JSON.stringify({ model: name, input: texts }),
        signal: AbortSignal.timeout(60_000),
        redirect: 'error',
      });
      if (!response.ok) throw new Error(`The embedding server answered ${response.status}`);
      const { data } = await response.json() as { data?: { index?: number; embedding?: unknown }[] };
      const vectors = [...(data ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).map((d) => d.embedding);
      if (vectors.length !== texts.length || !vectors.every((v) => Array.isArray(v) && v.length && v.every(Number.isFinite))) throw new Error('The embedding server sent an unexpected answer');
      return vectors as number[][];
    },
  };
}

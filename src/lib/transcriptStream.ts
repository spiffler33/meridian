/**
 * Decode the POST response progressively. Partial words never leave the
 * preview. An interrupted stream has no final transcript, even if it ends
 * immediately after a seemingly complete sentence.
 */
export async function transcriptStream(
  body: ReadableStream<Uint8Array>,
  preview: (text: string) => void,
): Promise<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let partial = '';
  let bytes = 0;

  function event(block: string): string | undefined {
    const data = block.split(/\r?\n/).filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).trimStart()).join('\n');
    if (!data) return;
    const packet = JSON.parse(data);
    if (packet?.type === 'transcript.text.delta' && typeof packet.delta === 'string') {
      partial += packet.delta;
      preview(partial);
    } else if (packet?.type === 'transcript.text.done' && typeof packet.text === 'string') {
      return packet.text.trim();
    } else if (packet?.type === 'error' || packet?.error) {
      throw new Error('Transcription stream failed');
    }
  }

  try {
    for (;;) {
      const { value, done } = await reader.read();
      bytes += value?.byteLength ?? 0;
      if (bytes > 4 * 1024 * 1024) throw new Error('Response too large');
      pending += decoder.decode(value, { stream: !done });
      const blocks = pending.split(/\r?\n\r?\n/);
      pending = done ? '' : blocks.pop() ?? '';
      for (const block of blocks) {
        const text = event(block);
        if (text !== undefined) return text;
      }
      if (done) throw new Error('Missing final transcript');
    }
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

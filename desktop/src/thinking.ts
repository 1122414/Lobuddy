export interface ExtractedThinking {
  reasoning: string;
  content: string;
  isUnclosedThink: boolean;
}

/**
 * Combines explicit model reasoning (streamed from DSH reasoning blocks) with
 * any inline `<think>...</think>` blocks emitted by OpenAI-compatible gateways,
 * including partial unclosed `<think>...` while streaming.
 */
export function extractThinking(rawContent: string, explicitReasoning?: string | null): ExtractedThinking {
  const parts: string[] = [];
  const trimmedExplicit = (explicitReasoning ?? '').trim();
  if (trimmedExplicit) parts.push(trimmedExplicit);

  let cleaned = rawContent;
  const closedRe = /<think>([\s\S]*?)<\/think>/gi;
  cleaned = cleaned.replace(closedRe, (_match, inner: string) => {
    const t = inner.trim();
    if (t) parts.push(t);
    return '';
  });

  let isUnclosedThink = false;
  const openIdx = cleaned.search(/<think>/i);
  if (openIdx >= 0) {
    const afterOpen = cleaned.slice(openIdx + '<think>'.length);
    if (!/<\/think>/i.test(afterOpen)) {
      isUnclosedThink = true;
      const t = afterOpen.trim();
      if (t) parts.push(t);
      cleaned = cleaned.slice(0, openIdx);
    }
  }

  return {
    reasoning: parts.join('\n\n').trim(),
    content: cleaned.trimStart(),
    isUnclosedThink,
  };
}

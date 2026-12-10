import type { Context } from '@deepseek-ai/cordis';
import { createUserMessage, ReasoningEffortId } from '@deepseek-ai/dsh-llm';
import { text, type ObjectValue } from './transport.js';

/** One auxiliary call, no tools, history or agent retry loop. The service owns its budget. */
export class AnalysisCalls {
  private active = new Map<string, AbortController>();
  constructor(private ctx: Context, private onUsage?: (id: string, usage: ObjectValue) => void) {}
  cancel(id?: string): void {
    for (const [key, controller] of this.active) if (!id || id === key) controller.abort();
  }
  async run(params: ObjectValue): Promise<ObjectValue> {
    const id = text(params.id, 128);
    const prompt = text(params.prompt, 8000);
    const instructions = params.instructions === undefined ? undefined : text(params.instructions,8000);
    if (Buffer.byteLength((instructions === undefined ? '' : instructions + '\n') + prompt, 'utf8') > 7000 || this.active.size) throw Error('Analysis unavailable');
    const maxTokens = params.maxTokens ?? 1024;
    if (maxTokens !== 1024 && maxTokens !== 2048) throw Error('Analysis unavailable');
    if (params.reasoningEffort !== undefined && params.reasoningEffort !== 'off') throw Error('Analysis unavailable');
    const controller = new AbortController();
    this.active.set(id, controller);
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
      let output = ''; let complete = false;
      let observedUsage: ObjectValue | undefined;
      for await (const chunk of this.ctx.llm.stream({
        provider: text(process.env.LOBUDDY_DSH_PROVIDER), model: text(process.env.LOBUDDY_DSH_MODEL),
        ...(params.reasoningEffort === 'off' ? { reasoningEffort: ReasoningEffortId('off') } : {}),
        ...(instructions === undefined ? {} : { system: instructions }),
        messages: [createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: prompt }] })],
        maxTokens, tools: [], signal: controller.signal,
      })) {
        if (chunk.type === 'text-delta') output += chunk.text;
        if (chunk.type === 'usage') {
          observedUsage = chunk.usage as unknown as ObjectValue;
          this.onUsage?.(id, observedUsage);
        }
        if (output.length > 16000) throw Error('Analysis output exceeded');
        if (chunk.type === 'finish') {
          if (chunk.reason.kind === 'max-tokens') throw Error('Analysis truncated');
          if (chunk.reason.kind !== 'stop') throw Error('Analysis incomplete');
          complete = true;
        }
      }
      if (!complete || controller.signal.aborted) throw Error('Analysis incomplete');
      return observedUsage ? { text: output, usage: observedUsage } : { text: output };
    } finally { clearTimeout(timer); this.active.delete(id); }
  }
}

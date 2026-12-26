import { randomUUID } from 'node:crypto';
import { JsonRecordSchema, type RuntimeSettings, type TurnState } from '@lobuddy/contracts';
import { executeWorkflow } from '@lobuddy/domain';
import { WorkflowRepository } from '../storage/workflows.js';
import { OutcomeRepository } from '../storage/outcomes.js';
import { GovernedTools } from '../tools/governed.js';

export class WorkflowExecution {
  constructor(readonly versions: WorkflowRepository,readonly outcomes: OutcomeRepository) {}
  async execute(state: TurnState, tools: GovernedTools, settings: RuntimeSettings, signal: AbortSignal,
    active: () => boolean, model: (prompt: string) => Promise<string>): Promise<string> {
    const version = this.versions.get(state.workflow_version); this.versions.active(version.definition.name);
    let calls = 0;
    const reserve = () => { if (++calls > settings.execution_max_tool_calls_per_task) throw Error('工作流调用预算已耗尽'); };
    const result = await executeWorkflow(version.definition,state.workflow_input,{
      signal,active,
      tool: async (name,args) => { reserve(); return tools.execute({ callId: randomUUID(),name,arguments: args }); },
      model: async prompt => { reserve(); return model(prompt); }, verify: () => JsonRecordSchema.parse(this.outcomes.get(state.turn_id)),
    });
    return typeof result === 'string' ? result : JSON.stringify(result,null,2);
  }
}

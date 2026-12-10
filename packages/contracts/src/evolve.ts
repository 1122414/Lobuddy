import { z } from 'zod';
import { unicodeString } from './values.js';

const text = (max: number, min = 1) => unicodeString({ min, max });

export const SelfEvolutionConfigSchema = z.strictObject({
  enabled: z.boolean().default(false),
  repo_path: text(1024, 0).default(''),
  max_changed_files: z.number().int().min(1).max(30).default(12),
  max_diff_lines: z.number().int().min(50).max(3000).default(800),
});
export type SelfEvolutionConfig = z.infer<typeof SelfEvolutionConfigSchema>;

export const SelfEvolutionConfigPatchSchema = z.strictObject({
  enabled: z.boolean().optional(),
  repo_path: text(1024, 0).optional(),
  max_changed_files: z.number().int().min(1).max(30).optional(),
  max_diff_lines: z.number().int().min(50).max(3000).optional(),
});
export type SelfEvolutionConfigPatch = z.infer<typeof SelfEvolutionConfigPatchSchema>;

export const SelfEvolutionStatusSchema = z.enum([
  'draft',
  'testing',
  'ready_for_approval',
  'applied',
  'rejected',
  'rolled_back',
  'failed',
]);
export type SelfEvolutionStatus = z.infer<typeof SelfEvolutionStatusSchema>;

export const SelfEvolutionProposalSchema = z.strictObject({
  id: text(128),
  title: text(160),
  rationale: text(600, 0).default(''),
  branch: text(128),
  base_head: text(64),
  applied_head: text(64, 0).default(''),
  worktree_path: text(1024, 0).default(''),
  status: SelfEvolutionStatusSchema,
  changed_files: z.array(text(512)).max(60).default([]),
  diff_lines: z.number().int().nonnegative().default(0),
  diff_preview: text(24000, 0).default(''),
  check_passed: z.boolean().default(false),
  check_summary: text(4000, 0).default(''),
  error: text(600, 0).default(''),
  created_at: z.number().finite(),
  updated_at: z.number().finite(),
  applied_at: z.number().finite().nullable().default(null),
  rolled_back_at: z.number().finite().nullable().default(null),
});
export type SelfEvolutionProposal = z.infer<typeof SelfEvolutionProposalSchema>;

export const SelfEvolutionViewSchema = z.strictObject({
  config: SelfEvolutionConfigSchema,
  repo_valid: z.boolean(),
  repo_reason: text(300, 0).default(''),
  current_head: text(64, 0).default(''),
  immutable_kernel: z.array(text(200)).max(60),
  proposals: z.array(SelfEvolutionProposalSchema).max(50),
  pending_health_proposal_id: text(128, 0).default(''),
});
export type SelfEvolutionView = z.infer<typeof SelfEvolutionViewSchema>;

export const SelfEvolutionProposalRefSchema = z.strictObject({
  proposal_id: text(128),
});

export const SelfEvolutionApplyResultSchema = z.strictObject({
  applied: z.boolean(),
  restart_required: z.boolean(),
  previous_head: text(64),
  applied_head: text(64),
  proposal: SelfEvolutionProposalSchema,
});
export type SelfEvolutionApplyResult = z.infer<typeof SelfEvolutionApplyResultSchema>;

export const SelfEvolutionRollbackResultSchema = z.strictObject({
  rolled_back: z.boolean(),
  restart_required: z.boolean(),
  restored_head: text(64),
  proposal: SelfEvolutionProposalSchema,
});
export type SelfEvolutionRollbackResult = z.infer<typeof SelfEvolutionRollbackResultSchema>;

export const SelfEvolveToolArgumentsSchema = z.strictObject({
  action: z.enum([
    'status',
    'search_code',
    'read_file',
    'create_proposal',
    'write_file',
    'patch_file',
    'diff',
    'run_check',
    'discard',
  ]),
  proposal_id: text(128).optional(),
  title: text(160).optional(),
  rationale: text(600, 0).optional(),
  query: text(200).optional(),
  path: text(512).optional(),
  content: text(120000, 0).optional(),
  old_string: text(20000).optional(),
  new_string: text(20000, 0).optional(),
  start_line: z.number().int().min(1).max(100000).optional(),
  max_lines: z.number().int().min(1).max(300).optional(),
});
export type SelfEvolveToolArguments = z.infer<typeof SelfEvolveToolArgumentsSchema>;

import { z } from 'zod';

// Only these labels can leave Electron's private reader. No document name,
// control text, coordinates, process ID or screenshot is part of this protocol.
export const TaskAppSchema = z.enum([
  'Codex','Cursor','VS Code','Xcode','IntelliJ IDEA','WebStorm','PyCharm','Android Studio','Zed','Windsurf','Antigravity','TRAE',
  '终端','iTerm2','Warp','Ghostty','Docker','Postman','Obsidian','Notion','Typora','Bear','Craft',
  'Figma','Sketch','Blender','Photoshop','Illustrator','Canva','剪映','Final Cut Pro','DaVinci Resolve','Premiere Pro',
  'Pages','Word','Excel','PowerPoint','Keynote','Numbers','WPS','Zotero','明日方舟','Steam',
  'GitHub','GitLab','MDN','Stack Overflow','arXiv','Hugging Face','维基百科','Google Scholar','PRTS',
]);
export type TaskApp = z.infer<typeof TaskAppSchema>;
export const TaskSignalSchema = z.strictObject({
  app: TaskAppSchema, web: z.boolean(),
  kind: z.enum(['测试','构建','导出','调试','代码审阅','编辑代码','查资料','记录笔记','处理文档','界面设计','剪辑','设置','游戏','应用']),
  subject: z.enum(['语音','界面布局','桌面交互','记忆','模型','性能','打包发布','版本管理','网络','数据存储','音频','视频','图片']).optional(),
  phase: z.enum(['visible','running','failed','passed']),
  source: z.enum(['window','ax','ocr']),
});
export type TaskSignal = z.infer<typeof TaskSignalSchema>;
export const LiveTaskSchema = z.strictObject({
  now: TaskSignalSchema,
  seenAt: z.number().int().positive(),
  // One change, not a trace of the user's desktop.
  before: TaskSignalSchema.optional(),
  sameWindow: z.boolean(),
});
export type LiveTask = z.infer<typeof LiveTaskSchema>;

// This request carries only user-named controls. It has no coordinates, action
// field, URL, key event, executable payload or replacement text.
export const GuideRequestSchema = z.strictObject({
  id:z.uuid(),
  targets:z.array(z.string().trim().min(1).max(64).regex(/^[^\p{Cc}\p{Cf}<>]+$/u)).min(1).max(3),
});
export type GuideRequest = z.infer<typeof GuideRequestSchema>;
export const GuideResultSchema = z.enum(['shown','missing','ambiguous','blocked','stopped','changed','unavailable','busy','timeout']);
export type GuideResult = z.infer<typeof GuideResultSchema>;

export const TaskFocusSchema = z.strictObject({
  app:TaskAppSchema,kind:z.enum(['测试','构建','导出']),subject:TaskSignalSchema.shape.subject,
});
export type TaskFocus = z.infer<typeof TaskFocusSchema>;
export const TaskResultSchema = z.strictObject({
  ...TaskFocusSchema.shape, last:z.enum(['passed','failed']),hadFailure:z.boolean(),guided:z.boolean(),
}).refine(row=>row.last !== 'failed' || row.hadFailure);
export type TaskResult = z.infer<typeof TaskResultSchema>;
export const TaskResultsSchema = z.array(TaskResultSchema).max(64)
  .refine(rows=>new Set(rows.map(row=>[row.app,row.kind,row.subject].join('/'))).size===rows.length);
export const TaskSupportRequestSchema = z.strictObject({focus:TaskFocusSchema,guideTurn:z.uuid().optional()});
export const TaskSupportSchema = z.enum(['normal','brief','step']);
export type TaskSupport = z.infer<typeof TaskSupportSchema>;

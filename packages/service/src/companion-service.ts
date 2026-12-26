import { join } from 'node:path';
import { CarePolicySchema, CompanionPolicySchema, LearningPolicySchema, type RuntimeSettings, type TurnState } from '@lobuddy/contracts';
import { FocusTimer, casefold } from '@lobuddy/domain';
import { Store } from './storage/database.js';
import { ChatRepository } from './storage/chat.js';
import { KnowledgeService } from './knowledge/service.js';
import { GrowthService } from './knowledge/growth.js';
import { ProjectService } from './knowledge/projects.js';
import { projectHandlers } from './knowledge/project-handlers.js';
import { LearningService } from './knowledge/learning.js';
import { CompanionDialogue } from './companion/dialogue.js';
import { CompanionHandoffs } from './companion/handoff.js';
import { PublicDiscovery } from './companion/discovery.js';
import { CareService } from './companion/care.js';
import { CareDelivery } from './companion/care-delivery.js';
import { Preferences } from './storage/preferences.js';
import { INVITATION_BUDGET } from './companion/invitations.js';
import { Companionship, proactiveInstruction } from './companion/policy.js';
import { CompanionAppearance } from './companion/appearance.js';
import { CompanionChatter } from './companion/chatter.js';
import { ThemeService } from './companion/themes.js';
import { memoryExpired } from './companion/topics.js';
import { TaskCoordinator } from './tasks/coordinator.js';
import { ImageStore } from './tools/images.js';
import type { Handlers } from './rpc-server.js';
import { WorkflowEvolution } from './knowledge/evolution.js';
import { JournalMemory } from './knowledge/journal.js';
import { learnSkill } from './knowledge/skill-learning.js';

export async function createCompanionServices(store: Store, settings: () => RuntimeSettings, images: ImageStore,
  knowledge: KnowledgeService, tasks: TaskCoordinator, dataDir:string, voiceActive: () => boolean = () => false, modelConfigured?: () => boolean) {
  const lifetime = new AbortController(), companionship = new Companionship(store);
  const projects = new ProjectService(store,knowledge.relationship,lifetime.signal);
  const learning = new LearningService(store,() => tasks.busy || voiceActive());
  const evolution = new WorkflowEvolution(tasks.workflows);
  const skillContext = knowledge.skillContext;
  knowledge.skillContext = state => {
    const context = skillContext(state);
    return context ? tasks.workflows.context(JSON.parse(context) as Record<string,unknown>,state.turn_id) : tasks.workflows.context({ skills: [] },state.turn_id);
  };
  const forget = knowledge.relationship.onForget;
  knowledge.relationship.onForget = sources => {
    forget?.(sources); evolution.forget(sources);
    for (const source of sources) store.run('DELETE FROM app_settings WHERE key=?',`care_clock:${source}`);
  };
  let analysisSignal: AbortSignal | undefined;
  const analyze = (prompt: string, signal: AbortSignal) => learning.analyze(prompt,signal,(p,s,max) => tasks.analyze(p,s,max,undefined,false,'relationship'));
  const dialogue = new CompanionDialogue(store,companionship,knowledge.relationship,projects,{
    enabled: () => learning.policy.enabled, quiet: () => tasks.busy || voiceActive() || focus.active,
    canReserve: (input,output,calls = 1) => learning.repo.canReserve(learning.clock(),learning.policy,{ calls,input_tokens: input,output_tokens: output }),
    enqueue: (kind,source) => learning.enqueue(kind,source),
    analyze: prompt => {
      if (!analysisSignal) throw Error('话题调用未取得后台执行权');
      return learning.analyze(prompt,analysisSignal,(p,s,max) => tasks.analyze(p,s,max,'off',true,'companion_topic'));
    },
  });
  const growth = new GrowthService(dialogue,tasks.turns);
  const journal = new JournalMemory(dialogue,dataDir);
  knowledge.journalContext = (state,admit,task,hasGuidance) => journal.context(state,growth.allowed(state),admit,task,hasGuidance);
  const revokeJournal = async () => {
    for (const turn of journal.revoke()) await tasks.cancel(turn);
  };
  knowledge.growthContext = state => growth.context(state);
  const handoffs = new CompanionHandoffs(dialogue, session => tasks.activeStates().some(state => state.session_id === session), turns => {
    // cancel marks the turn and aborts tool authority synchronously, then waits for engine acknowledgement.
    for (const state of tasks.activeStates()) if (turns.includes(state.turn_id)) void tasks.cancel(state.turn_id).catch(() => {});
  });
  const care = new CareService(store,knowledge,projects);
  care.onChange = () => { dialogue.clear(); handoffs.reconcile(); };
  knowledge.relationship.onCare = (items,session) => { for (const item of items) care.admit(item,session); };
  knowledge.gateway.onChange = () => { care.reconcile(); handoffs.reconcile(); };
  knowledge.projectContext = state => projects.context(state);
  knowledge.dialogueContext = state => handoffs.context(state) + dialogue.context(state);
  knowledge.relationship.onInvalidate = () => {
    growth.resetObservation();
    journal.revoke();
    dialogue.clear();
    // New runs receive fresh engine sessions; history remains an audit record, not context authority.
    store.run('DELETE FROM engine_session');
    handoffs.reconcile();
    care.reconcile();
  };
  handoffs.reconcile(); knowledge.relationship.recover(); knowledge.bootstrap();
  learning.handlers.set('relationship',{ calls: 1,input_tokens: 8192,output_tokens: 1024,run: async (source,signal) => {
    if (!knowledge.relationship.enabled) return { skipped: 'relationship_disabled' };
    const message = knowledge.relationship.sources([source])[0];
    if (!message) return { skipped: 'forgotten_source' };
    return knowledge.relationship.analyze(message.session_id,prompt => analyze(prompt,signal),growth.topicRequest(source));
  } });
  learning.handlers.set('companion_topic',{ ...INVITATION_BUDGET,releaseUnusedCalls: true,run: async (source,signal) => {
    analysisSignal = signal; try { return await dialogue.prepare(source); } finally { analysisSignal = undefined; }
  } });
  learning.handlers.set('skill_evidence',{ calls: 0,input_tokens: 0,output_tokens: 0,run: async (source,signal) => {
    signal.throwIfAborted(); return learnSkill(knowledge.skills,tasks.turns.get(source));
  } });
  learning.handlers.set('workflow_proposal',{ calls: 1,input_tokens: 8192,output_tokens: 2048,run: async (source,signal) => {
    const epoch = knowledge.relationship.epoch();
    const current = () => !signal.aborted && learning.policy.enabled && epoch === knowledge.relationship.epoch() && knowledge.relationship.sources([source]).length > 0;
    const result = await evolution.generate(source,(prompt,max) => learning.analyze(prompt,signal,(p,s,n) => tasks.analyze(p,s,n,undefined,false,'workflow_proposal'),max),signal,current);
    return result ? { version_id: result.version_id,status: result.status } : { skipped: 'no_verified_improvement_source' };
  } });
  learning.handlers.set('maintenance',{ calls: 0,input_tokens: 0,output_tokens: 0,run: async (_source,signal) => {
    let expired = 0, duplicates = 0; const seen = new Set<string>(), profiles = new Map<string,Set<string>>();
    for (const item of knowledge.repo.list(undefined,'active',undefined,10000)) {
      signal.throwIfAborted(); if (!settings().memory_lint_enabled) break;
      expired += Number(memoryExpired(item)); const key = `${item.memory_type}:${casefold(item.content.trim())}`;
      duplicates += Number(seen.has(key)); seen.add(key);
      if (['user_profile','system_profile'].includes(item.memory_type) && item.title) {
        const key = `${item.memory_type}:${item.title}`, values = profiles.get(key) ?? new Set<string>(); values.add(item.content); profiles.set(key,values);
      }
    }
    const stale = knowledge.activeSkills().filter(skill => new Date(skill.last_used_at ?? skill.created_at).getTime() < Date.now() - settings().skill_stale_review_days * 86400000).length;
    return { expired_memories: expired,duplicate_memories: duplicates,possible_conflicts: [...profiles.values()].filter(values => values.size > 1).length,stale_skills: stale,read_only: true };
  } });
  learning.consumers = () => [
    { setting: 'learning.enabled（技能证据）',enabled: learning.policy.enabled,consumer: 'skill_evidence',behavior: '有证据的结果或明确纠正生成待审候选，不把技能读取计为成功' },
    { setting: 'learning.enabled（工作流提议）',enabled: learning.policy.enabled,consumer: 'workflow_proposal',behavior: '已验证轨迹触发有预算提议；固定隔离评测，不扩大权限' },
    { setting: 'relationship_enabled',enabled: knowledge.relationship.enabled && learning.policy.enabled,consumer: 'relationship',behavior: '有来源的相处学习与语义摘要；前台优先，按日预算限制' },
    { setting: 'learning.enabled（陪伴话题）',enabled: learning.policy.enabled,consumer: 'companion_topic',behavior: '比较有效话题，选择说/稍后/放弃；自然短句经独立审查，最多两次分析，共享日额度' },
    { setting: 'memory_lint_enabled',enabled: settings().memory_lint_enabled && learning.policy.enabled,consumer: 'maintenance',behavior: '每日只读巡检，不自动删除资料' },
    { setting: 'memory_profile_daily_consolidation',enabled: false,consumer: '未接入',behavior: '独立画像整理未启用；不以配置值冒充运行' },
  ];
  const appearance = new CompanionAppearance(store,settings().data_dir); await appearance.initialize();
  const chatter = new CompanionChatter({
    store,
    analyze: (prompt, signal) => tasks.analyze(prompt, signal, 1024, 'off', true, 'chatter'),
    canRunAi: () => (modelConfigured ? modelConfigured() : tasks.connected) && !tasks.busy && !voiceActive() && !focus.active && !companionship.policy.do_not_disturb,
  });
  const themes = new ThemeService(store,appearance,images,join(settings().data_dir,'images'));
  const focus = new FocusTimer(settings,session => {
    knowledge.recordFocus(session.id,session.minutes); companionship.trigger({ event: 'focus_finished' });
  });
  const delivery = new CareDelivery(care,dialogue,companionship,() => tasks.busy || voiceActive() || focus.active || tasks.approvals.list().length > 0);
  const preferences = new Preferences(store);
  if (store.created && !preferences.get('companion_policy') && !preferences.get('learning_policy')) {
    companionship.configure({ ...companionship.policy,daily_limit: 5,interval_minutes: 60 });
    await learning.configure({ ...learning.policy,daily_calls: 40,daily_input_tokens: 160000,daily_output_tokens: 20000 });
  }
  const discovery = new PublicDiscovery(store,() => tasks.busy || voiceActive() || focus.active || companionship.engaged ||
    companionship.policy.do_not_disturb || !companionship.policy.enabled || !learning.policy.enabled);
  let timer: ReturnType<typeof setInterval> | undefined;
  const start = () => {
    learning.start(); if (timer) return;
    timer = setInterval(() => {
      try {
        focus.poll(); handoffs.reconcile(); delivery.tick(); dialogue.enqueue();
        void discovery.tick().catch(() => {});
      } catch { if (timer) clearInterval(timer); timer = undefined; }
      try {
        if (learning.idle && !voiceActive() && !focus.active) growth.reflect();
      } catch { growth.resetObservation(); }
    },1000); timer.unref();
  };
  const beforeStart = (state: TurnState) => {
    discovery.activity();
    if (learning.policy.enabled) knowledge.relationship.immediate(state.session_id,state.turn_id,state.input_text);
    companionship.respond(state.input_text); dialogue.respond(state);
    growth.begin(state);
    delivery.respond(state);
    const instruction = proactiveInstruction(state.input_text);
    if (instruction !== undefined) companionship.configure({ ...companionship.policy,enabled: instruction });
  };
  const settled = (state: TurnState) => {
    journal.settled(state);
    const outcome = tasks.ledger.outcomes.get(state.turn_id);
    growth.settled(state,outcome);
    if (state.status === 'completed') {
      if (knowledge.relationship.enabled) learning.enqueue('relationship',state.turn_id);
      companionship.trigger({ event: 'conversation_finished' });
    }
    if (['verified','failed'].includes(outcome.verdict) || /^(?:以后|下次)(?:整理|归纳)/u.test(state.input_text)) {
      learning.enqueue('skill_evidence',state.turn_id);
      if (outcome.verdict === 'verified') learning.enqueue('workflow_proposal',state.turn_id);
    }
  };
  const handlers: Handlers = { ...knowledge.handlers(), ...growth.handlers(()=>journal.manner()), ...projectHandlers(projects,tasks),
    'growth.milestones': () => {
      const {pet_sleepy_start_hour,pet_sleepy_end_hour}=settings();
      return journal.milestones(pet_sleepy_start_hour,pet_sleepy_end_hour);
    },
    'journal.revoke': async () => { await revokeJournal(); return {accepted:true}; },
    'journal.task_support': ({focus:target,guideTurn}) => {
      if (guideTurn) {
        const state = tasks.activeStates().find(turn=>turn.turn_id===guideTurn && turn.status==='running');
        if (!state || !growth.allowed(state)) return 'normal';
      } else {
        const {state,policy} = companionship, now = companionship.clock();
        const day = companionship.dayAt?.(now);
        const used = day && day > state.day ? 0 : state.used;
        if (dialogue.learning.quiet() || tasks.approvals.list().length || companionship.engaged ||
          !policy.enabled || policy.do_not_disturb || !care.inWindow() || state.notice ||
          (state.pending && now < state.pending_expires) || used >= policy.daily_limit ||
          now < state.cooldown_until || now-state.last_shown < policy.interval_minutes*60) return 'normal';
      }
      return journal.support(target);
    },
    'care.get': () => care.view(),
    'care.configure': (p,c) => care.configure(p,c.requestId),
    'care.update': (p,c) => care.update(p,c.requestId),
    'care.preset': async p => {
      const expected = p.revision ?? care.policy.revision, priorCompanion = companionship.policy,priorLearning = learning.policy;
      await learning.activity();
      if (care.policy.revision !== expected || companionship.policy !== priorCompanion || learning.policy !== priorLearning) throw Error('设置已更新，请刷新后再应用预设');
      const nextCompanion = CompanionPolicySchema.parse({...priorCompanion,daily_limit:5,interval_minutes:60});
      const nextLearning = LearningPolicySchema.parse({...priorLearning,daily_calls:40,daily_input_tokens:160000,daily_output_tokens:20000});
      const nextCare = CarePolicySchema.parse({...care.policy,revision:expected+1,enabled:true,start_hour:9,end_hour:23});
      store.transaction(() => {
        preferences.set('companion_policy',JSON.stringify(nextCompanion));
        preferences.set('learning_policy',JSON.stringify(nextLearning));
        preferences.set('care_policy',JSON.stringify(nextCare));
      });
      companionship.policy = nextCompanion; learning.policy = nextLearning; care.policy = nextCare;
      dialogue.clear(); learning.start(); return nextCare;
    },
    'companionship.presented': p => ({accepted: companionship.presented(p.notice_id)}),
    'companionship.visibility': p => { if (!p.visible) delivery.hide(); return {accepted: true}; },
    'discovery.get': () => discovery.view(),
    'discovery.configure': (p,c) => discovery.configure(c.requestId,p),
    'discovery.refresh': () => discovery.requestRefresh(),
    'session.history': p => new ChatRepository(store).messages(p.session_id),
    'session.delete': p => {
      growth.beforeSessionDelete(p.session_id);
      const deleted = new ChatRepository(store).deleteSession(p.session_id);
      if (deleted) journal.sessionDeleted(p.session_id);
      return { deleted };
    },
    'workflow.list': () => tasks.workflows.versions(),
    'workflow.propose': (p,c) => evolution.propose(p.definition,p.reason,[c.requestId]),
    'workflow.evaluate': async (p,c) => { const epoch = knowledge.relationship.epoch(); return evolution.evaluate(p.version_id,AbortSignal.any([c.signal,lifetime.signal]),() => epoch === knowledge.relationship.epoch()); },
    'workflow.enable': p => { tasks.workflows.enable(p.version_id); return { changed: true }; },
    'workflow.disable': p => { tasks.workflows.disable(p.version_id); return { changed: true }; },
    'workflow.rollback': p => { tasks.workflows.rollback(p.version_id); return { changed: true }; },
    'learning.get': () => learning.view(), 'learning.configure': async p => {
      const pausing = learning.policy.enabled && !p.enabled;
      const result = await learning.configure(p);
      if (pausing) {
        growth.resetObservation();
        // Only foreground sessions can have seen an observation.
        store.run("DELETE FROM engine_session WHERE lane='foreground'");
      }
      return result;
    },
    'dialogue.get': p => ({ state: dialogue.state(p.session_id) ?? null, boundaries: dialogue.boundaries() }),
    'dialogue.boundary.remove': p => { dialogue.release(p.boundary_id); return { changed: true }; },
    'companionship.source': p => ({ label: dialogue.label(p.source_id),reason: '来自你明确保存的相处记录；不是读取屏幕或其他应用' }),
    'companionship.overview': () => companionship.topics.overview(), 'companionship.topics': () => companionship.topics.list(),
    'companionship.topic.unblock': p => { companionship.topics.feedback(p.topic_id,'unblock'); return { changed: true }; },
    'companionship.get': () => companionship.policy, 'companionship.configure': p => companionship.configure(p),
    'companionship.activity': async p => { if (p.typing || p.conversation) { discovery.activity('ambient'); await learning.activity(); } companionship.engage(p); return { accepted: true }; },
    'companionship.trigger': p => { companionship.trigger(p); dialogue.enqueue(); return { accepted: true }; },
    'companionship.feedback': p => { companionship.feedback(p); return { accepted: true }; },
    'companionship.accept': p => {
      const previous = store.connection.prepare('SELECT 1 FROM companion_handoff WHERE notice_id=?').get(p.notice_id);
      if (!previous && !companionship.presented(p.notice_id)) throw Error('这句话暂时不适合接续');
      return handoffs.accept(p.notice_id,p.session_id);
    },
    'companionship.poll': () => { delivery.poll(); return companionship.poll(focus.active,tasks.busy || voiceActive() || tasks.approvals.list().length > 0); },
    'companion.chatter': (p, c) => chatter.generate(p, c.signal),
    'companion.get': () => appearance.value, 'companion.save': p => appearance.save(p), 'companion.import': p => appearance.importImage(p.path),
    'companion.import_avatar': p => appearance.importAvatar(p.path),
    'theme.list': () => themes.list(), 'theme.save': p => themes.save(p),
    'theme.apply': async p => { await themes.apply(p.theme_id); return { applied: true }; },
    'theme.delete': p => ({ deleted: themes.remove(p.theme_id) }), 'theme.from_image': p => themes.fromImage(p.image_id),
    'focus.get': () => focus.view(), 'focus.start': p => { focus.start(p.minutes); return focus.view(); },
    'focus.pause': () => { focus.pause(); return focus.view(); }, 'focus.resume': () => { focus.resume(); return focus.view(); },
    'focus.stop': () => { focus.stop(); return focus.view(); },
  };
  // Ensure user edits preempt background derivation, and update running contexts after the write.
  const mutate = ['memory.save','memory.delete','preference.save','relationship.edit','relationship.resolve','relationship.forget','relationship.configure'];
  const skillMutations = ['skill.save','skill.toggle','skill.archive','skill.candidate.resolve'];
  const growthMutations = ['growth.save','growth.forget','session.delete'];
  const preempt = new Set([...mutate,...skillMutations,...growthMutations,'care.configure','care.update','care.preset','project.create','project.edit','project.bind','source.share','source.import_file','source.forget','source.correct','source.move',
    'workflow.propose','workflow.evaluate','workflow.enable','workflow.disable','workflow.rollback']);
  for (const method of Object.keys(handlers) as (keyof Handlers)[]) {
    const handler = handlers[method]!;
    const wrapped = async (params: never, context: never) => {
      start(); handoffs.reconcile(); if (preempt.has(method)) await learning.activity();
      const result = await (handler as (p: never,c: never) => unknown)(params,context);
      if (method === 'relationship.configure' || method === 'learning.configure' || method === 'care.preset') {
        if (!knowledge.relationship.enabled || !learning.policy.enabled) await revokeJournal();
      }
      handoffs.reconcile();
      if (skillMutations.includes(method)) knowledge.relationship.invalidate();
      if (mutate.includes(method) || growthMutations.includes(method)) {
        // A request already sent to a provider cannot be retracted by changing a local projection.
        for (const state of tasks.activeStates()) {
          if (state.lane === 'foreground' && (mutate.includes(method) || growth.stale(state.turn_id))) await tasks.cancel(state.turn_id);
        }
      }
      return result;
    };
    Object.assign(handlers,{ [method]: wrapped });
  }
  return { handlers, learning, dialogue, handoffs, companionship, projects, focus, appearance, themes, discovery, care, delivery, beforeStart, settled, start,
    journal, canObserve: (state:TurnState) => growth.allowed(state), deskCharacter: () => growth.portrait(),
    close: async () => { lifetime.abort(); if (timer) clearInterval(timer); focus.stop(); await discovery.close(); await learning.close(); } };
}

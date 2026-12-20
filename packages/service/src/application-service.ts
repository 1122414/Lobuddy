import { join } from 'node:path';
import { mkdirSync, lstatSync } from 'node:fs';
import { guideTargets } from '@lobuddy/domain';
import { ServiceConnectSchema, type ServiceEvent } from '@lobuddy/contracts';
import { createStorageService } from './storage-service.js';
import { TaskCoordinator } from './tasks/coordinator.js';
import { ImageStore } from './tools/images.js';
import { DshRuntime, type Engine } from './engine/runtime.js';
import { RpcFault } from './fault.js';
import type { Handlers } from './rpc-server.js';
import { KnowledgeService } from './knowledge/service.js';
import { OnboardingService } from './knowledge/onboarding.js';
import { createCompanionServices } from './companion-service.js';
import { LocalScheduler } from './companion/scheduler.js';
import { openDeskLink } from './companion/desk-link.js';
import { hasHeadroom, magpieEndpoint } from './companion/desk-budget.js';
import { resolveWallTime } from '@lobuddy/domain';
import { DelegationRecovery } from './tasks/recovery.js';
import { VoiceService } from './voice/service.js';
import type { SpeechDriver } from '@lobuddy/speech';
import { TurnSendSchema } from '@lobuddy/contracts';
import { ChatRepository } from './storage/chat.js';
import { ConfigToolService } from './tools/configure.js';
import { calculateTodayUsageCost, PricingService } from './config/pricing.js';
import { SelfEvolutionService } from './evolve/service.js';
import { AgentMediaLensService } from './butler/media-lens.js';
import { ExternalMcpService } from './butler/mcp-plugins.js';
import { WatchlistService } from './butler/watchlist.js';
import { BriefingDelivery } from './butler/briefing-delivery.js';
import { ActivityReviewService } from './butler/activity-review.js';
import { DailyNarrativeService } from './butler/daily-narrative.js';
import { DelegationToolService } from './butler/delegation-tool.js';
import type { ComputerUseDriver } from './tools/computer-use.js';

export async function createApplicationService(input: unknown, publish: (event: ServiceEvent) => void,
  engineFactory?: () => Engine, speechDriver?: SpeechDriver, computerUse?: ComputerUseDriver) {
  const options = ServiceConnectSchema.parse(input);
  if (!options.storage) throw new RpcFault('invalid_request');
  const storage = createStorageService({ ...options.storage,environment: options.config });
  let tasks: TaskCoordinator | undefined;
  let companion: Awaited<ReturnType<typeof createCompanionServices>> | undefined;
  let scheduler: LocalScheduler | undefined;
  let voice: VoiceService | undefined;
  try {
    if (options.storage.create) mkdirSync(options.storage.workspace, { recursive: true, mode: 0o700 });
    if (!lstatSync(options.storage.workspace).isDirectory()) throw new RpcFault('unavailable');
    const images = new ImageStore(join(options.storage.data, 'images'));
    const engine = options.engine;
    storage.settings.setCredentialStatus({ ...Object.fromEntries(Object.entries(options.credentials ?? {}).map(([key,value]) => [key,Boolean(value)])),llm_api_key: Boolean(engine?.apiKey || options.credentials?.llm_api_key) });
    const configured = Boolean(engine || engineFactory);
    const knowledge = new KnowledgeService(storage.store, () => storage.settings.effective());
    let configTool: ConfigToolService | undefined;
    let delegationTool: DelegationToolService | undefined;
    const mediaLens = new AgentMediaLensService(storage.store);
    const mcpPlugins = new ExternalMcpService(storage.store);
    const pricing = new PricingService(storage.store);
    const evolution = new SelfEvolutionService({
      store: storage.store,
      dataDir: options.storage.data,
      defaultRepoPath: engine?.applicationRoot ?? process.cwd(),
      isLocked: () => Boolean(configTool?.isGroupLocked('self_evolution')),
      onChanged: scope => configTool?.emitChanged(scope),
    });
    const activityReview = new ActivityReviewService(storage.store);
    const dailyNarrative = new DailyNarrativeService({
      store: storage.store,
      analyze: (prompt, signal) => coordinator.analyze(prompt, signal, 1024, 'off', true, 'daily_report'),
      canRunAi: () => configured && !coordinator.busy && !Boolean(voice?.active),
    });
    const searchCredentials = () => ({
      bocha_api_key: options.credentials?.bocha_api_key,
      tavily_api_key: options.credentials?.tavily_api_key,
    });
    const watchlist = new WatchlistService(storage.store, {
      mediaLens,
      searchCredentials,
      onChanged: scope => configTool?.emitChanged(scope),
    });
    const coordinator: TaskCoordinator = tasks = new TaskCoordinator({ store: storage.store, settings: () => storage.settings.effective(),
      images, applicationRoot: engine?.applicationRoot ?? process.cwd(), searchCredentials, computerUse, publish: event => {
        if (voice?.active && event.turn_id) voice.turnEvent(event.turn_id,event.kind,coordinator.turns.get(event.turn_id).output_text);
        publish(event);
      },
      context: async state => knowledge.prepare(state,companion?.canObserve(state) ? await companion.journal.readTask(state,computerUse) : undefined),
      knowledge: (...args) => knowledge.tools(coordinator.approvals)(...args),
      configure: async (request, state, approve, signal, active) => {
        if (!configTool) throw Error('配置工具尚未连接');
        if (request.name === 'lobuddy_settings_read') return configTool.readSettings(request.arguments);
        return configTool.configure(request.arguments, state, approve, active, signal);
      },
      butler: async (request, state, approve, signal, active) => {
        if (signal.aborted || !active()) throw Error('管家工具已取消');
        if (request.name === 'lobuddy_delegation_manage') {
          if (!delegationTool) throw Error('委托管理工具尚未连接');
          return delegationTool.handle(request.arguments, state, approve, signal, active);
        }
        if (request.name === 'lobuddy_activity_review') {
          return JSON.stringify(activityReview.review(request.arguments));
        }
        if (request.name === 'lobuddy_media_inspect') {
          const a = request.arguments;
          return mediaLens.inspect(a.action, a.target, a.limit, a.timestamp_seconds, signal);
        }
        if (request.name === 'lobuddy_mcp_call') {
          return mcpPlugins.handleTool(request.arguments, approve, signal, active);
        }
        if (request.name === 'lobuddy_self_evolve') {
          return evolution.handleTool(request.arguments, signal);
        }
        const args = request.arguments;
        if (args.action === 'list') return JSON.stringify({ items: watchlist.list(), cards: watchlist.listCards('', 'unread', 12), daily_limit: watchlist.preferences().daily_limit });
        if ((args.action === 'delete' || args.action === 'save') && configTool?.isGroupLocked('briefing')) {
          throw Error('「简报与关注列表」已被用户锁定，禁止助手增删或修改关注项');
        }
        if (args.action === 'delete') {
          if (!args.watch_id) throw Error('缺少要删除的 watch_id');
          return JSON.stringify({ deleted: watchlist.remove(args.watch_id) });
        }
        if (args.action === 'refresh') {
          return JSON.stringify(await watchlist.refresh(args.watch_id ?? '', signal));
        }
        if (!args.title || !args.sources?.length) throw Error('保存关注卡需要提供 title 和至少一个 sources 来源');
        return JSON.stringify(watchlist.save({
          id: args.watch_id ?? '',
          title: args.title,
          domain: args.domain ?? '通用',
          keywords: args.keywords ?? [],
          sources: args.sources,
          enabled: args.enabled ?? true,
        }));
      },
      beforeStart: state => companion?.beforeStart(state), settled: state => companion?.settled(state),
      onAuxiliaryUsage: source => configTool?.emitChanged('usage', { source }),
      engine: engineFactory ?? (() => {
        if (!engine) throw new RpcFault('unavailable');
        return new DshRuntime({ ...engine, home: join(options.storage!.data, 'dsh'), workspace: options.storage!.workspace });
      }) });
    companion = await createCompanionServices(storage.store, () => storage.settings.effective(), images, knowledge, coordinator, options.storage.data,
      id => scheduler?.repo.event('focus-' + id,'focus_finished'), () => Boolean(voice?.active), () => configured);
    const companionship = companion;
    const schedule = scheduler = new LocalScheduler(coordinator,companionship,() => storage.settings.effective(),() => ({
      key: options.credentials?.typesafe_api_key ?? '',secrets: [engine?.apiKey ?? '',...Object.values(options.credentials ?? {})],
    }));
    configTool = new ConfigToolService({
      store: storage.store,
      settings: storage.settings,
      knowledge,
      appearance: companionship.appearance,
      themes: companionship.themes,
      companionship: companionship.companionship,
      care: companionship.care,
      focus: companionship.focus,
      discovery: companionship.discovery,
      learning: companionship.learning,
      watchlist,
      pricing,
      ledger: coordinator.ledger,
      stopJev: () => schedule.decisions.stop(),
      publish,
    });
    const configService = configTool;
    const onboarding = new OnboardingService(storage.store, {
      settings: storage.settings,
      knowledge,
      companionship: companionship.companionship,
      watchlist,
      onChanged: scope => configService.emitChanged(scope),
    });
    const briefingDelivery = new BriefingDelivery(storage.store, watchlist);
    companionship.companionship.onBriefingPresented = notice => briefingDelivery.markPresented(companionship.companionship, notice);
    companionship.companionship.onBriefingFeedback = (notice, action) => briefingDelivery.handleFeedback(notice, action);
    companionship.handoffs.briefingContext = noticeId => briefingDelivery.contextForNotice(noticeId);
    const delegations = schedule.delegations;
    delegationTool = new DelegationToolService(delegations, {
      onChanged: scope => configService.emitChanged(scope),
    });
    const speech = voice = new VoiceService(storage.store,speechDriver,() => options.credentials?.fish_api_key ?? '',{
      prepare: async () => { await companionship.learning.activity(); await coordinator.prepare(); },
      submit: async (session,text,id) => { await companionship.learning.activity(); return coordinator.submit(id,TurnSendSchema.parse({ session_id: session,text })); },
      cancel: id => coordinator.cancel(id),
    });
    await speech.initialize(); schedule.voiceActive = () => speech.active; schedule.stopVoice = async () => { await speech.stop(); };
    schedule.onIdleTick = () => watchlist.maybeAutoRefresh({ quiet: schedule.quiet() });
    schedule.onPower = suspended => {
      watchlist.power(suspended);
      mcpPlugins.power(suspended);
    };
    const recovery = new DelegationRecovery(coordinator,() => storage.settings.effective());
    const handlers: Handlers = { ...storage.handlers, ...companionship.handlers,
      'voice.get': () => speech.view(), 'voice.configure': p => speech.configure(p), 'voice.download': () => speech.download(),
      'voice.start': p => {
        if (schedule.suspended || !configured) throw new RpcFault('unavailable');
        if (!new ChatRepository(storage.store).getSession(p.session_id)) throw new RpcFault('invalid_request');
        return speech.start(p.session_id);
      },
      'voice.stop': () => speech.stop(), 'voice.mute': p => speech.mute(p.voice_id,p.muted),
      'voice.frame': p => speech.frame(p), 'voice.poll': p => speech.poll(p),
      'schedule.get': p => schedule.repo.view(p.delegation_id),
      'schedule.resolve': p => ({ at: resolveWallTime(p.local,p.timezone) }),
      'runtime.power': async p => { await schedule.power(p.suspended); return { accepted: true }; },
      'notification.list': () => schedule.notifications.list().map(item => ({...item,decision:schedule.decisions.repo.get(item.id) ?? null})), 'jev.status': () => schedule.decisions.view(),
      'notification.next': () => { schedule.decisions.poll(); return schedule.notifications.next(schedule.quiet()); },
      'notification.displayed': p => { const accepted = schedule.notifications.displayed(p.batch_id,schedule.quiet()); schedule.repo.completeDeliveries(); return { accepted }; },
      'notification.read': p => { const result = schedule.notifications.read(p.notification_id); schedule.repo.completeDeliveries(); return result; },
      'delegation.list': () => delegations.repo.list(), 'delegation.get': p => delegations.detail(p.delegation_id),
      'delegation.create': (p,c) => { if (p.project_id) companionship.projects.scope(p.project_id,''); return delegations.repo.create(c.requestId,p); },
      'delegation.confirm': (p,c) => delegations.change(c.requestId,'confirm',p),
      'delegation.edit': (p,c) => delegations.change(c.requestId,'edit',p),
      'delegation.pause': (p,c) => delegations.change(c.requestId,'pause',p),
      'delegation.resume': (p,c) => delegations.change(c.requestId,'resume',p),
      'delegation.cancel': (p,c) => delegations.change(c.requestId,'cancel',p),
      'delegation.run': async (p,c) => { if (schedule.suspended) throw new RpcFault('unavailable'); await companionship.learning.activity(); return delegations.run(c.requestId,p); },
      'delegation.recover': async p => {
        if (schedule.suspended) throw new RpcFault('unavailable'); await companionship.learning.activity();
        recovery.recover(p); return delegations.detail(p.delegation_id);
      },
      'settings.patch': async params => {
        await companionship.learning.activity(); await schedule.decisions.stop();
        const result = storage.settings.patch(params); knowledge.bootstrap();
        configService.emitChanged('settings', { restart_required: result.restart_required });
        return result;
      },
      'profile.onboarding.get': () => onboarding.get(),
      'profile.onboarding.save': async p => {
        await companionship.learning.activity();
        return onboarding.save(p);
      },
      'config.ui.get': () => configService.uiPreferences(),
      'config.ui.set': p => configService.setUiPreferences(p),
      'config.changes.list': p => configService.listChanges(p.session_id, p.limit),
      'config.revert': async p => {
        await companionship.learning.activity();
        return configService.revertChange(p.change_id);
      },
      'watchlist.list': () => watchlist.list(),
      'watchlist.save': p => watchlist.save(p),
      'watchlist.delete': p => ({ deleted: watchlist.remove(p.watch_id) }),
      'watchlist.refresh': async (p, c) => {
        await companionship.learning.activity();
        return watchlist.refresh(p.watch_id, c.signal);
      },
      'briefing.feed.list': p => watchlist.listCards(p.watch_id, p.status, p.limit),
      'briefing.feed.feedback': p => watchlist.feedback(p.card_id, p.action),
      'knowledge.archive': p => {
        const archived = knowledge.archiveKnowledge(p);
        if (p.card_id) {
          try { watchlist.feedback(p.card_id, 'save'); } catch { /* Card may already be removed. */ }
        }
        configService.emitChanged('knowledge.archive');
        return archived;
      },
      'briefing.preferences.get': () => watchlist.preferences(),
      'briefing.preferences.configure': p => watchlist.configurePreferences(p),
      'briefing.preferences.reset': p => watchlist.resetPreferences(p.key),
      'usage.today': () => {
        const model = storage.settings.effective().llm_model;
        const today = coordinator.ledger.todayUsage();
        const entries = coordinator.ledger.todayUsageEntries();
        const activePricing = pricing.resolve(model);
        const calc = calculateTodayUsageCost(entries, activePricing);
        return {
          ...today,
          model,
          cost_cny: calc.cost_cny,
          offpeak_savings_cny: calc.offpeak_savings_cny,
          active_rule_label: calc.active_rule_label,
          active_multiplier: calc.active_multiplier,
          pricing: activePricing,
        };
      },
      'config.pricing.get': () => pricing.view(storage.settings.effective().llm_model),
      'config.pricing.set': p => {
        const result = pricing.set(storage.settings.effective().llm_model, p, 'user');
        configService.emitChanged('config.pricing', { model: result.targetModel });
        return result.view;
      },
      'config.locks.get': () => configService.locks(),
      'config.locks.set': p => configService.setLocks(p),
      'evolve.get': () => evolution.view(),
      'evolve.configure': p => evolution.configure(p),
      'evolve.apply': p => evolution.applyProposal(p.proposal_id),
      'evolve.rollback': p => evolution.rollbackProposal(p.proposal_id),
      'evolve.discard': p => evolution.discardProposal(p.proposal_id),
      'activity.review': p => activityReview.review(p),
      'butler.daily_narrative': async p => {
        const narrative = await dailyNarrative.generate(p);
        const insight = companionship.journal.insight(p.day);
        if (!insight) return narrative;
        return {...narrative,insights:[insight,...narrative.insights.filter(item => item !== insight)].slice(0,Math.max(1,narrative.insights.length))};
      },
      'plugin.media_lens.get': () => mediaLens.view(),
      'plugin.media_lens.configure': p => {
        const saved = mediaLens.configure(p);
        configService.emitChanged('plugin.media_lens');
        return saved;
      },
      'plugin.media_lens.doctor': (_p, c) => mediaLens.doctor(c.signal),
      'plugin.mcp.list': () => mcpPlugins.view(),
      'plugin.mcp.save': p => {
        const saved = mcpPlugins.save(p);
        configService.emitChanged('plugin.mcp');
        return saved;
      },
      'plugin.mcp.delete': p => {
        const deleted = mcpPlugins.remove(p.id);
        if (deleted) configService.emitChanged('plugin.mcp');
        return { deleted };
      },
      'plugin.mcp.doctor': (p, c) => mcpPlugins.doctor(p.id, c.signal),
      'service.health': () => ({ protocol: 2, engine: configured ? 'dsh' : 'ts-unconfigured',
        connected: coordinator.connected, voice_available: Boolean(speechDriver), model_configured: configured }),
      'turn.send': async (params, context) => {
        if (schedule.suspended || !configured && !params.workflow_id && !guideTargets(params.text)) throw new RpcFault('unavailable');
        await companionship.learning.activity(); companionship.start();
        return coordinator.submit(context.requestId, params);
      },
      'turn.cancel': params => coordinator.cancel(params.turn_id),
      'task.list': () => coordinator.turns.list(), 'task.get': params => coordinator.turns.get(params.turn_id),
      'task.outcome': params => coordinator.ledger.outcomes.get(params.turn_id),
      'approval.list': () => coordinator.approvals.list(),
      'approval.resolve': params => ({ accepted: coordinator.approvals.resolve(params.approval_id, params.approved) }),
      'progress.get': () => coordinator.ledger.summary(),
      'image.import': params => images.importFile(params.path), 'image.get': params => images.get(params.image_id),
    };
    const companionTrigger = handlers['companionship.trigger']!;
    handlers['companionship.trigger'] = async (p,c) => {
      const result = await companionTrigger(p,c);
      if (p.event === 'app_returned') schedule.repo.event('returned-' + c.requestId,'app_returned'); return result;
    };
    const companionPoll = handlers['companionship.poll']!;
    handlers['companionship.poll'] = async (p, c) => {
      const primary = await companionPoll(p, c);
      if (primary) return primary;
      const busy = coordinator.busy || Boolean(voice?.active) || coordinator.approvals.list().length > 0;
      return briefingDelivery.poll(companionship.companionship, companionship.focus.active, busy);
    };
    const broadcastConfig = [
      'companion.save',
      'companion.import',
      'companion.import_avatar',
      'theme.apply',
      'companionship.configure',
      'care.configure',
      'discovery.configure',
      'focus.start',
      'focus.pause',
      'focus.resume',
      'focus.stop',
    ] as const;
    for (const method of broadcastConfig) {
      const inner = handlers[method];
      if (!inner) continue;
      Object.assign(handlers, {
        [method]: async (p: never, c: never) => {
          const result = await (inner as (a: never, b: never) => unknown)(p, c);
          configService.emitChanged(method);
          return result;
        },
      });
    }
    companionship.start(); schedule.start();
    const desk = engine && magpieEndpoint(engine) ? await openDeskLink(options.storage.data, {
      knowledge, character: companionship.deskCharacter, state: () => {
        const policy = companionship.companionship.policy, settings = storage.settings.effective();
        const connected = engine.model === settings.llm_model && engine.baseUrl === settings.llm_base_url;
        const busy = coordinator.busy || Boolean(voice?.active) || coordinator.approvals.list().length > 0;
        const social = policy.enabled && !policy.do_not_disturb && !companionship.focus.active &&
          !companionship.companionship.engaged && companionship.learning.policy.enabled;
        return { connected, busy, social, discovery: social ? companionship.discovery.view().items.at(0) : undefined };
      },
      headroom: signal => hasHeadroom(engine,signal),
      reserveBackground: admit => companionship.learning.repo.reserveOnce(companionship.learning.clock(),
        companionship.learning.policy,{ calls: 1,input_tokens: 8192,output_tokens: 1024 },admit),
      analyze: (prompt,signal,direct) => coordinator.analyze(prompt,signal,1024,'off',true,direct ? 'desk_qq' : 'desk_friend'),
    }).catch(() => undefined) : undefined;
    if (desk) {
      const context = knowledge.dialogueContext;
      knowledge.dialogueContext = state => context(state) + desk.context(state.input_text);
    }
    let closing: Promise<void> | undefined;
    return { handlers, tasks: coordinator, scheduler: schedule, voice: speech, store: storage.store, close: () => closing ??= (async () => {
      await desk?.close();
      mcpPlugins.closeAll();
      await speech.close(); await schedule.close(); await companionship.close(); await coordinator.close(); storage.close();
    })() };
  } catch (error) { await voice?.close(); await scheduler?.close(); await companion?.close(); await tasks?.close(); storage.close(); throw error; }
}

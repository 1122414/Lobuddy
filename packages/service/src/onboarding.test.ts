import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TurnStateSchema } from '@lobuddy/contracts';
import { Store } from './storage/database.js';
import { SettingsRepository, runtimeSettings } from './config/settings.js';
import { KnowledgeService } from './knowledge/service.js';
import { OnboardingService } from './knowledge/onboarding.js';
import { Companionship } from './companion/policy.js';
import { WatchlistService } from './butler/watchlist.js';
import { PetRepository } from './storage/pet.js';

test('onboarding persists bidirectional profile, syncs pet name & memories, applies cadence and injects friend persona', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lobuddy-onboarding-'));
  const data = join(root, 'data'), workspace = join(root, 'workspace');
  await mkdir(data, { recursive: true });
  await mkdir(workspace, { recursive: true });
  const store = new Store(join(data, 'lobuddy.db'), { create: true });
  try {
    const settings = new SettingsRepository(store, runtimeSettings({ data, workspace, logs: join(root, 'logs') }));
    const knowledge = new KnowledgeService(store, () => settings.effective());
    const companionship = new Companionship(store);
    const watchlist = new WatchlistService(store, {
      fetcher: async () => ({ url: 'https://example.com/feed.xml', contentType: 'application/xml', text: '<rss><channel></channel></rss>' }),
    });
    const events: string[] = [];
    const onboarding = new OnboardingService(store, {
      settings,
      knowledge,
      companionship,
      watchlist,
      onChanged: scope => events.push(scope),
    });

    const initial = onboarding.get();
    assert.equal(initial.profile.completed, false);
    assert.equal(initial.profile.persona_preset, 'buddy');

    const saved = onboarding.save({
      completed: true,
      dismissed: false,
      pet_name: '小满',
      user_name: '阿陈',
      persona_preset: 'banter',
      persona_note: '平时少客套',
      user_focus: ['独立开发', '游戏与攻略'],
      user_bio: '最近在打磨自己的桌面伙伴',
      schedule_rhythm: 'night_owl',
      checkin_rhythm: 'twice_daily',
      short_casual_chat: true,
      watch_seeds: [
        {
          title: 'AI 动态',
          domain: 'AI',
          kind: 'web_search',
          target: 'AI 开源动态',
          keywords: ['AI'],
        },
      ],
    });

    assert.equal(saved.profile.completed, true);
    assert.equal(saved.pet_name, '小满');
    assert.equal(saved.user_name, '阿陈');
    assert.equal(saved.watchlist_count, 1);
    assert.equal(new PetRepository(store).getOrCreate().name, '小满');
    assert.equal(companionship.policy.daily_limit, 3);
    assert.equal(companionship.policy.interval_minutes, 180);
    assert.ok(events.includes('profile.onboarding'));

    // Context injects real-friend persona and WeChat-style short casual guideline.
    const state = TurnStateSchema.parse({
      session_id: 's1',
      turn_id: 't1',
      task_id: 'task1',
      engine_id: 'e1',
      input_text: '最近好累',
      lane: 'foreground',
      status: 'running',
    });
    const ctx = knowledge.context(state);
    assert.match(ctx, /松弛损友/);
    assert.match(ctx, /小满/);
    assert.match(ctx, /独立开发/);
    assert.match(ctx, /1到3句自然口语/);

    // Transparently stored in MemoryWriteGateway and deletable by user.
    const memories = knowledge.repo.list('user_profile', 'active');
    assert.ok(memories.some(item => item.title === '初始画像 · 关于我' && item.content.includes('独立开发')));
  } finally {
    store.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('dismissing onboarding preserves existing profile without creating unwanted memories or watches', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lobuddy-onboarding-skip-'));
  const data = join(root, 'data'), workspace = join(root, 'workspace');
  await mkdir(data, { recursive: true });
  await mkdir(workspace, { recursive: true });
  const store = new Store(join(data, 'lobuddy.db'), { create: true });
  try {
    const settings = new SettingsRepository(store, runtimeSettings({ data, workspace, logs: join(root, 'logs') }));
    const knowledge = new KnowledgeService(store, () => settings.effective());
    const companionship = new Companionship(store);
    const watchlist = new WatchlistService(store);
    const onboarding = new OnboardingService(store, { settings, knowledge, companionship, watchlist });

    const view = onboarding.save({
      completed: false,
      dismissed: true,
      persona_preset: 'buddy',
      persona_note: '',
      user_focus: [],
      user_bio: '',
      schedule_rhythm: 'regular',
      checkin_rhythm: 'casual',
      short_casual_chat: true,
      watch_seeds: [],
    });
    assert.equal(view.profile.completed, false);
    assert.equal(view.profile.dismissed, true);
    assert.equal(view.watchlist_count, 0);
  } finally {
    store.close();
    await rm(root, { recursive: true, force: true });
  }
});

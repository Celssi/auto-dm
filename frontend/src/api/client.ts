import { getAuthToken } from '../lib/authToken';
import type { LevelUpPreview } from '../types';

const BASE = '/api';
const NETWORK_ERROR = 'Could not reach the server. It may be waking up. Try again in a moment.';

async function authHeaders(): Promise<Record<string, string>> {
  try {
    const token = await getAuthToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch (error) {
    if (isNetworkError(error)) {
      throw new TypeError(NETWORK_ERROR, { cause: error });
    }
    throw error;
  }
}

function isNetworkError(error: unknown): boolean {
  return error instanceof TypeError && /fetch|network|load failed/i.test(error.message);
}

function parseErrorBody(err: string, statusText: string): Error {
  try {
    const parsed = JSON.parse(err) as { detail?: string | { msg?: string }[] };
    if (typeof parsed.detail === 'string') {
      return new Error(parsed.detail);
    }
    if (Array.isArray(parsed.detail)) {
      return new Error(parsed.detail.map((d) => d.msg || JSON.stringify(d)).join('; '));
    }
  } catch {
    /* keep raw body */
  }
  return new Error(err || statusText);
}

async function requestOnce<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(await authHeaders()),
        ...init?.headers,
      },
    });
  } catch (error) {
    if (isNetworkError(error)) {
      throw new TypeError(NETWORK_ERROR, { cause: error });
    }
    throw error;
  }
  if (!res.ok) {
    throw parseErrorBody(await res.text(), res.statusText);
  }
  return res.json();
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method || 'GET').toUpperCase();
  const retries = method === 'GET' || method === 'HEAD' ? 2 : 0;
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await requestOnce<T>(path, init);
    } catch (error) {
      lastError = error;
      const retryable = error instanceof TypeError && error.message === NETWORK_ERROR;
      if (!retryable || attempt === retries) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
    }
  }
  throw lastError;
}

export type StreamHandler = (event: string, data: unknown) => void;

export interface BookMeta {
  id: string;
  label: string;
  faction: string;
  page_offset: number;
  aliases: string[];
}

export interface BookBookmark {
  id: string;
  book_id: string;
  page: number;
  label: string;
  created_at: string;
}

export interface BookLastRead {
  book_id: string;
  page: number;
}

export interface BookState {
  bookmarks: BookBookmark[];
  lastByGame: Record<string, BookLastRead>;
}

async function readSse(path: string, body: unknown, onEvent: StreamHandler): Promise<void> {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(await authHeaders()),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.text();
    try {
      const parsed = JSON.parse(err) as { detail?: string | { msg?: string }[] };
      if (typeof parsed.detail === 'string') {
        throw new Error(parsed.detail);
      }
      if (Array.isArray(parsed.detail)) {
        throw new Error(parsed.detail.map((d) => d.msg || JSON.stringify(d)).join('; '));
      }
    } catch (e) {
      if (e instanceof Error && e.message !== err) throw e;
    }
    throw new Error(err || res.statusText);
  }
  if (!res.body) {
    throw new Error('No response body');
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let currentEvent = '';
  let dataLines: string[] = [];

  const flush = () => {
    if (!dataLines.length && !currentEvent) return;
    const raw = dataLines.join('\n');
    dataLines = [];
    const event = currentEvent || 'message';
    currentEvent = '';
    let parsed: unknown = raw;
    try {
      parsed = JSON.parse(raw);
    } catch {
      /* keep raw string */
    }
    onEvent(event, parsed);
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const rawLine of lines) {
      const line = rawLine.replace(/\r$/, '');
      if (line.startsWith('event:')) {
        currentEvent = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      } else if (line === '') {
        flush();
      }
    }
  }
  flush();
}

export const api = {
  health: () =>
    request<{
      indexed: boolean;
      indexed_by_game?: Record<string, boolean>;
      chunk_counts?: Record<string, number>;
      claude_configured: boolean;
      claude_model: string;
      last_recall?: { hits?: number; total?: number; recall?: number } | null;
    }>('/health'),
  keepalive: () => request<{ ok: boolean; ts: number }>('/keepalive'),

  getSettings: () => request<{ settings: { include_faerun: boolean; use_rerank: boolean } }>('/settings'),
  updateSettings: (settings: Partial<{ include_faerun: boolean; use_rerank: boolean }>) =>
    request<{ settings: { include_faerun: boolean; use_rerank: boolean } }>('/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),

  getGames: () => request<{ games: { id: string; label: string }[] }>('/games'),
  listBooks: (gameId = 'dnd5e') => request<{ books: BookMeta[] }>(`/books?game_id=${encodeURIComponent(gameId)}`),
  getBookState: () => request<BookState>('/books/state'),
  saveBookState: (body: Partial<BookState>) =>
    request<BookState>('/books/state', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  createBookFileTicket: (bookId: string, gameId = 'dnd5e') =>
    request<{ ticket: string; expires_in: number }>(`/books/${bookId}/ticket?game_id=${encodeURIComponent(gameId)}`),
  bookFileUrl: (bookId: string, gameId = 'dnd5e', ticket?: string) => {
    const params = new URLSearchParams({ game_id: gameId });
    if (ticket) params.set('ticket', ticket);
    return `${BASE}/books/${bookId}/file?${params.toString()}`;
  },

  listCharacters: () => request<{ characters: { id: string; name: string; game_id?: string }[] }>('/characters'),
  getCharacter: (id: string) => request<{ character: Record<string, unknown> }>(`/characters/${id}`),
  getCharacterOptions: (includeFaerun = false, gameId = 'dnd5e') =>
    request<Record<string, unknown>>(
      `/characters/options?include_faerun=${includeFaerun}&game_id=${encodeURIComponent(gameId)}`,
    ),
  getCharacterSummary: (id: string) =>
    request<{ summary: Record<string, unknown>; character: Record<string, unknown> }>(`/characters/${id}/summary`),
  createCharacter: (character: Record<string, unknown>) =>
    request<{ id: string; character: Record<string, unknown> }>('/characters', {
      method: 'POST',
      body: JSON.stringify({ character }),
    }),
  previewCharacter: (character: Record<string, unknown>, finalize = true) =>
    request<{ character: Record<string, unknown>; summary?: Record<string, unknown> }>(
      `/characters/preview?finalize=${finalize ? 'true' : 'false'}`,
      {
        method: 'POST',
        body: JSON.stringify({ character }),
      },
    ),
  updateCharacter: (id: string, character: Record<string, unknown>) =>
    request<{ character: Record<string, unknown> }>(`/characters/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ character }),
    }),
  patchLiveCharacter: (id: string, body: { heroic_inspiration?: boolean }) =>
    request<{ character: Record<string, unknown> }>(`/characters/${id}/live`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  rebuildCharacter: (id: string) =>
    request<{ character: Record<string, unknown> }>(`/characters/${id}/rebuild`, { method: 'POST' }),
  getLevelUpPreview: (id: string, className?: string) =>
    request<{ preview: LevelUpPreview }>(
      `/characters/${id}/level-up-preview${className ? `?class_name=${encodeURIComponent(className)}` : ''}`,
    ),
  levelUpCharacter: (
    id: string,
    body?: {
      hp_roll?: number;
      asi_choices?: Record<string, unknown>[];
      class_name?: string;
      cantrips?: string[];
      prepared_spells?: string[];
      known_spells?: string[];
      feature_choices?: Record<string, unknown>;
      fighting_style_feat?: string;
      weapon_mastery?: string[];
      human_skill?: string;
      versatile_origin_feat?: string;
    },
  ) =>
    request<{ character: Record<string, unknown>; summary: Record<string, unknown> }>(`/characters/${id}/level-up`, {
      method: 'POST',
      body: JSON.stringify(body || {}),
    }),
  addMulticlass: (id: string, class_name: string) =>
    request<{ character: Record<string, unknown>; summary: Record<string, unknown> }>(`/characters/${id}/multiclass`, {
      method: 'POST',
      body: JSON.stringify({ class_name }),
    }),
  deleteCharacter: (id: string) => request<{ ok: boolean }>(`/characters/${id}`, { method: 'DELETE' }),

  listAdventures: (campaignId?: string) =>
    request<{ adventures: AdventureMeta[] }>(
      campaignId ? `/adventures?campaign_id=${encodeURIComponent(campaignId)}` : '/adventures',
    ),
  getAdventure: (id: string) => request<{ adventure: AdventureFull }>(`/adventures/${id}`),
  createAdventure: (body: CreateAdventureBody) =>
    request<{ id: string; adventure: AdventureFull }>('/adventures', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateAdventure: (id: string, meta: Record<string, unknown>, outline?: string) =>
    request<{ adventure: AdventureFull }>(`/adventures/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ meta, outline }),
    }),
  deleteAdventure: (id: string) => request<{ ok: boolean }>(`/adventures/${id}`, { method: 'DELETE' }),
  startAdventureSession: (adventureId: string) =>
    request<{ session_id: string; created: boolean; activated?: boolean }>(`/adventures/${adventureId}/start-session`, {
      method: 'POST',
    }),
  completeAdventure: (adventureId: string) =>
    request<{
      adventure: AdventureFull;
      next_adventure: NextAdventure | null;
      player_progress: PlayerProgress;
    }>(`/adventures/${adventureId}/complete`, { method: 'POST' }),

  listSessions: (includeArchived = false) =>
    request<{ sessions: SessionMeta[] }>(includeArchived ? '/sessions?include_archived=true' : '/sessions'),
  getSession: (id: string) => request<{ session: SessionFull }>(`/sessions/${id}`),
  createSession: (body: CreateSessionBody) =>
    request<{ id: string; session: SessionFull }>('/sessions', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateSession: (id: string, body: { name?: string; archived?: boolean }) =>
    request<{ session: SessionFull }>(`/sessions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  getPlaySettings: (id: string) =>
    request<{ story_mode: StoryMode; card_source: CardSource }>(`/sessions/${id}/play-settings`),
  updatePlaySettings: (id: string, body: { story_mode?: StoryMode; card_source?: CardSource }) =>
    request<{ story_mode: StoryMode; card_source: CardSource }>(`/sessions/${id}/play-settings`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteSession: (id: string) => request<{ ok: boolean }>(`/sessions/${id}`, { method: 'DELETE' }),
  getSessionRecap: (id: string, force = false) =>
    request<SessionRecap>(`/sessions/${id}/recap${force ? '?force=true' : ''}`),
  getSessionWorld: (id: string, refresh = false) =>
    request<SessionWorld>(`/sessions/${id}/world${refresh ? '?refresh=true' : ''}`),

  chatStream: (sessionId: string, message: string, onEvent: StreamHandler) =>
    readSse(`/sessions/${sessionId}/chat/stream`, { message }, onEvent),
  getShortcuts: (gameId = 'dnd5e', characterId?: string) => {
    const params = new URLSearchParams({ game_id: gameId });
    if (characterId) params.set('character_id', characterId);
    return request<{ shortcuts: Shortcut[] }>(`/sessions/shortcuts?${params}`);
  },
  getOracles: () => request<{ oracles: Oracle[] }>('/sessions/oracles'),
  runOracle: (sessionId: string, oracle_id: string, likelihood_level = 'fifty_fifty') =>
    request<{ summary: string }>(`/sessions/${sessionId}/oracle`, {
      method: 'POST',
      body: JSON.stringify({ oracle_id, likelihood_level }),
    }),
  runShortcut: (sessionId: string, shortcut_id: string, params?: Record<string, unknown>) =>
    request<Record<string, unknown>>(`/sessions/${sessionId}/shortcut`, {
      method: 'POST',
      body: JSON.stringify({ shortcut_id, params: params || {} }),
    }),
  rollShortcut: (sessionId: string, shortcutId: string, params: Record<string, unknown>, preRolled?: number[]) =>
    request<ChatResult & { shortcut?: { dice?: { rolls?: number[]; total?: number }; user_message?: string } }>(
      `/sessions/${sessionId}/shortcut`,
      {
        method: 'POST',
        body: JSON.stringify({
          shortcut_id: shortcutId,
          params,
          pre_rolled: preRolled ?? null,
          narrate: true,
        }),
      },
    ),
  rollShortcutStream: (
    sessionId: string,
    shortcutId: string,
    params: Record<string, unknown>,
    preRolled: number[] | undefined,
    onEvent: StreamHandler,
  ) =>
    readSse(
      `/sessions/${sessionId}/shortcut/stream`,
      {
        shortcut_id: shortcutId,
        params,
        pre_rolled: preRolled ?? null,
        narrate: true,
      },
      onEvent,
    ),
  getLonelog: (sessionId: string) => request<{ lines: string[] }>(`/sessions/${sessionId}/lonelog`),
  getAudit: (sessionId: string, limit = 200) =>
    request<{ events: AuditEvent[] }>(`/sessions/${sessionId}/audit?limit=${limit}`),
  beginSession: (sessionId: string) => request<BeginSessionResult>(`/sessions/${sessionId}/begin`, { method: 'POST' }),
  getSessionCombat: (sessionId: string) =>
    request<{ combat_state: CombatStateSnapshot }>(`/sessions/${sessionId}/combat`),
  sessionCombatAction: (sessionId: string, body: { action: string; target_id?: string }) =>
    request<{
      combat_state?: CombatStateSnapshot;
      events?: string[];
      character?: import('../types').Character;
      error?: string;
    }>(`/sessions/${sessionId}/combat`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  searchRules: (question: string, include_faerun = false, gameId = 'dnd5e', generateAnswer = true) =>
    request<{ answer: string; sources: Source[] }>('/rules/search', {
      method: 'POST',
      body: JSON.stringify({
        question,
        include_faerun,
        game_id: gameId,
        generate_answer: generateAnswer,
      }),
    }),
  reindex: (include_faerun = false, onEvent?: StreamHandler, confirmDropFaerun = false, gameId = 'dnd5e') =>
    readSse(
      '/index/reindex',
      { include_faerun, confirm_drop_faerun: confirmDropFaerun, game_id: gameId },
      onEvent ?? (() => undefined),
    ),
  getGlossary: () => request<{ count: number; entries: Record<string, unknown> }>('/glossary'),
  lookupGlossary: (names: string[], use_rag = true) =>
    request<{
      entries: Record<string, { kind: string; title: string; summary: string | null; level?: number }>;
    }>('/glossary/lookup', { method: 'POST', body: JSON.stringify({ names, use_rag }) }),

  listCampaigns: () => request<{ campaigns: CampaignMeta[] }>('/campaigns'),
  getCampaign: (id: string) => request<{ campaign: CampaignFull }>(`/campaigns/${id}`),
  listCampaignAdventures: (campaignId: string) =>
    request<{ adventures: AdventureMeta[] }>(`/campaigns/${campaignId}/adventures`),
  getCampaignEntities: (campaignId: string) =>
    request<{ entities: JournalEntity[] }>(`/campaigns/${campaignId}/entities`),
  createCampaign: (body: { name: string; story_arc?: string; character_ids?: string[] }) =>
    request<{ id: string; campaign: CampaignFull }>('/campaigns', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateCampaign: (
    id: string,
    body: { name?: string; story_arc?: string; status?: string; character_ids?: string[] },
  ) =>
    request<{ campaign: CampaignFull }>(`/campaigns/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  copyCampaign: (id: string, body: { character_id: string; name?: string }) =>
    request<{ campaign_id: string; campaign: CampaignFull }>(`/campaigns/${id}/copy`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteCampaign: (id: string) => request<{ ok: boolean }>(`/campaigns/${id}`, { method: 'DELETE' }),
  getCampaignNpc: (campaignId: string, npcId: string) =>
    request<{ npc: JournalEntry }>(`/campaigns/${campaignId}/npcs/${npcId}`),
  updateCampaignNpc: (campaignId: string, npcId: string, body: { name: string; body: string }) =>
    request<{ npc: JournalEntry }>(`/campaigns/${campaignId}/npcs/${npcId}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  getCampaignLocation: (campaignId: string, locationId: string) =>
    request<{ location: JournalEntry }>(`/campaigns/${campaignId}/locations/${locationId}`),
  updateCampaignLocation: (campaignId: string, locationId: string, body: { name: string; body: string }) =>
    request<{ location: JournalEntry }>(`/campaigns/${campaignId}/locations/${locationId}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  bootstrapCampaign: (body: BootstrapCampaignBody) =>
    request<BootstrapCampaignResult>('/play/bootstrap', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  bootstrapCampaignAdventure: (body: BootstrapAdventureBody) =>
    request<BootstrapCampaignResult>('/play/bootstrap-adventure', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  generateCampaign: (body: GenerateCampaignBody) =>
    request<GenerateCampaignResult>('/play/generate-campaign', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  brambletrekGetHeader: (charId: string) =>
    request<import('../types').BrambletrekCharacterHeader>(`/brambletrek/characters/${charId}/header`),
  brambletrekUpdateCharacter: (charId: string, character: Record<string, unknown>) =>
    request<{ character: Record<string, unknown>; header: import('../types').BrambletrekCharacterHeader }>(
      `/brambletrek/characters/${charId}`,
      { method: 'PUT', body: JSON.stringify({ character }) },
    ),
  brambletrekDrawTable: (charId: string, table: 'reason' | 'background' | 'trinket') =>
    request<{ card: string; band: string; summary?: string; preview?: string; character: Record<string, unknown> }>(
      `/brambletrek/characters/${charId}/draw-table`,
      { method: 'POST', body: JSON.stringify({ table }) },
    ),
  brambletrekDrawResources: (charId: string, sessionId?: string) => {
    const q = sessionId ? `?session_id=${encodeURIComponent(sessionId)}` : '';
    return request<ResourceDraftResponse>(`/brambletrek/characters/${charId}/draw-resources${q}`, {
      method: 'POST',
    });
  },
  brambletrekResourceBonus: (
    charId: string,
    stat: 'health' | 'morale' | 'supplies',
    sessionId?: string,
    draft?: Record<string, unknown>,
  ) => {
    const q = sessionId ? `?session_id=${encodeURIComponent(sessionId)}` : '';
    return request<ResourceDraftResponse>(`/brambletrek/characters/${charId}/resource-bonus${q}`, {
      method: 'POST',
      body: JSON.stringify({ stat, draft: draft ?? null }),
    });
  },
  brambletrekApplyResources: (charId: string, sessionId?: string, draft?: Record<string, unknown>) => {
    const q = sessionId ? `?session_id=${encodeURIComponent(sessionId)}` : '';
    return request<{ character: Record<string, unknown> }>(`/brambletrek/characters/${charId}/apply-resources${q}`, {
      method: 'POST',
      body: JSON.stringify({ draft: draft ?? null }),
    });
  },
  brambletrekRollLegacy: (charId: string) =>
    request<{ legacy_id: string; legacy_label: string; roll_formatted?: string }>(
      `/brambletrek/characters/${charId}/roll-legacy`,
      { method: 'POST' },
    ),
  brambletrekLegacyAbilities: (charId: string) =>
    request<{ abilities: import('../types').LegacyAbility[] }>(`/brambletrek/characters/${charId}/legacy-abilities`),
  brambletrekReasonEnding: (reasonBand: string) =>
    request<{ preview: string }>(`/brambletrek/reason-ending?reason_band=${encodeURIComponent(reasonBand)}`),
  brambletrekCharacterTablePreview: (table: 'reason' | 'background' | 'trinket', band: string, card = '') => {
    const params = new URLSearchParams({ table, band });
    if (card) params.set('card', card);
    return request<{ preview: string }>(`/brambletrek/character-table-preview?${params}`);
  },
  brambletrekDeckStatus: (charId: string) => request<{ remaining: number }>(`/brambletrek/deck/${charId}`),
  brambletrekDeckReset: (charId: string) =>
    request<{ remaining: number }>(`/brambletrek/deck/${charId}/reset`, { method: 'POST' }),
  brambletrekDeckDraw: (charId: string, count = 1) =>
    request<{ ok?: boolean; cards?: string[]; remaining?: number; summary?: string }>(
      `/brambletrek/deck/${charId}/draw?count=${count}`,
      { method: 'POST' },
    ),
  brambletrekGetJourney: (sessionId: string) =>
    request<{ pending_journey: import('../types').PendingJourney | null }>(
      `/brambletrek/sessions/${sessionId}/journey`,
    ),
  brambletrekApplyJourney: (sessionId: string, eventIndex: number) =>
    request<{
      summary?: string;
      item_error?: string | null;
      character?: Record<string, unknown>;
      pending_journey?: import('../types').PendingJourney | null;
    }>(`/brambletrek/sessions/${sessionId}/journey/apply`, {
      method: 'POST',
      body: JSON.stringify({ event_index: eventIndex }),
    }),
  brambletrekDrawJourneyItem: (sessionId: string, eventIndex: number) =>
    request<{
      item_error?: string | null;
      character?: Record<string, unknown>;
      pending_journey?: import('../types').PendingJourney | null;
    }>(`/brambletrek/sessions/${sessionId}/journey/draw-item`, {
      method: 'POST',
      body: JSON.stringify({ event_index: eventIndex }),
    }),
  brambletrekMarkItemSpent: (sessionId: string, card: string) =>
    request<{ character?: Record<string, unknown> }>(
      `/brambletrek/sessions/${sessionId}/journey/mark-item-spent`,
      { method: 'POST', body: JSON.stringify({ card }) },
    ),
  brambletrekStartJourneyCombat: (sessionId: string, eventIndex: number) =>
    request<{
      combat_preview?: string;
      combat?: import('../types').BrambletrekCombatState | null;
      pending_journey?: import('../types').PendingJourney | null;
      dragonkeep?: import('../types').DragonkeepState | null;
    }>(`/brambletrek/sessions/${sessionId}/journey/start-combat`, {
      method: 'POST',
      body: JSON.stringify({ event_index: eventIndex }),
    }),
  brambletrekStartCombat: (sessionId: string, rank: string, suit: string) =>
    request<{ combat_preview?: string; combat?: import('../types').BrambletrekCombatState | null }>(
      `/brambletrek/sessions/${sessionId}/combat/start`,
      { method: 'POST', body: JSON.stringify({ rank, suit }) },
    ),
  brambletrekGetCombat: (sessionId: string) =>
    request<{ combat: import('../types').BrambletrekCombatState | null }>(`/brambletrek/sessions/${sessionId}/combat`),
  brambletrekCombatAction: (sessionId: string, action: string, handIndex = -1) =>
    request<{
      combat?: import('../types').BrambletrekCombatState | null;
      character?: Record<string, unknown>;
      dragonkeep?: import('../types').DragonkeepState | null;
      log?: string[];
    }>(`/brambletrek/sessions/${sessionId}/combat`, {
      method: 'POST',
      body: JSON.stringify({ action, hand_index: handIndex }),
    }),
  brambletrekFinishJourney: (sessionId: string) =>
    request<{
      character?: Record<string, unknown>;
      pending_journey?: null;
      dragonkeep?: import('../types').DragonkeepState;
    }>(`/brambletrek/sessions/${sessionId}/journey/finish-day`, { method: 'POST' }),
  brambletrekDiscardJourney: (sessionId: string) =>
    request<{ pending_journey?: null }>(`/brambletrek/sessions/${sessionId}/journey/discard`, { method: 'POST' }),
  brambletrekGetDragonkeep: (sessionId: string) =>
    request<{
      dragonkeep: import('../types').DragonkeepState | null;
      pending_journey?: import('../types').PendingJourney | null;
    }>(`/brambletrek/sessions/${sessionId}/dragonkeep`),
  brambletrekInitDragonkeep: (sessionId: string) =>
    request<{
      dragonkeep: import('../types').DragonkeepState;
      pending_journey?: import('../types').PendingJourney | null;
    }>(`/brambletrek/sessions/${sessionId}/dragonkeep/init`, { method: 'POST' }),
  brambletrekDragonkeepAction: (sessionId: string, action: string, gem = '', eventIndex = -1) =>
    request<{
      dragonkeep: import('../types').DragonkeepState;
      pending_journey?: import('../types').PendingJourney | null;
      character?: Record<string, unknown>;
      combat?: import('../types').BrambletrekCombatState | null;
      summary?: string;
    }>(`/brambletrek/sessions/${sessionId}/dragonkeep/action`, {
      method: 'POST',
      body: JSON.stringify({ action, gem, event_index: eventIndex }),
    }),
};

export interface AdventureMeta {
  id: string;
  name: string;
  mode: string;
  status?: string;
  campaign_id?: string;
  character_id?: string;
  game_id?: string;
  sequence?: number;
  source_module?: ModuleSource;
}

export interface AdventureFull extends AdventureMeta {
  theme?: string;
  log?: string;
  include_faerun?: boolean;
  campaign_id?: string;
  player_progress?: PlayerProgress;
}

export interface PlayerProgress {
  stage: string;
  completed_beats: string[];
  has_active_beat: boolean;
  adventure_complete?: boolean;
}

export interface NextAdventure {
  id: string;
  name: string;
}

export interface CombatantSnapshot {
  id: string;
  name: string;
  kind: 'player' | 'enemy' | 'ally';
  monster_name?: string;
  initiative: number;
  hp: number;
  max_hp: number;
  ac: number;
  attack_bonus?: number;
  damage?: string;
  conditions?: string[];
}

export interface CombatStateSnapshot {
  encounter_id: string;
  encounter_name: string;
  round: number;
  turn_index: number;
  current_combatant_id: string;
  order: string[];
  combatants: CombatantSnapshot[];
  status: 'active' | 'ended';
}

export interface CampaignMeta {
  id: string;
  name: string;
  status?: string;
  character_ids?: string[];
}

export interface JournalEntry {
  id: string;
  campaign_id: string;
  name: string;
  body: string;
}

export interface JournalEntity {
  kind: 'npc' | 'location';
  name: string;
  body: string;
}

export interface CampaignFull extends CampaignMeta {
  story_arc?: string;
  character_ids?: string[];
  npcs?: { id: string; name: string }[];
  locations?: { id: string; name: string }[];
  generation_mode?: string;
  source_module?: ModuleSource;
  theme?: string;
  adventure_count?: number;
}

export interface ModuleSource {
  title: string;
  source_label?: string;
  chapter?: string;
  pages?: string;
  notes?: string;
}

export interface SessionMeta {
  id: string;
  name: string;
  character_id: string;
  adventure_id: string;
  archived?: boolean;
  created_at?: string;
}

export interface SessionRecap {
  text: string;
  message_count: number;
}

export interface WorldEntry {
  name: string;
  body: string;
  source?: string;
}

export interface SessionWorld {
  npcs: WorldEntry[];
  locations: WorldEntry[];
  message_count: number;
}

export interface ChatMessage {
  role: string;
  content: string;
}

export type StoryMode = 'player' | 'ai_narrator';
export type CardSource = 'virtual' | 'physical';

export interface SessionFull extends SessionMeta {
  include_faerun?: boolean;
  messages?: ChatMessage[];
  lonelog?: string;
  extras?: {
    story_mode?: StoryMode;
    card_source?: CardSource;
    [key: string]: unknown;
  };
}

export interface BeginSessionResult {
  session_id: string;
  adventure_id: string;
  opening_scene: string;
  message: ChatMessage;
}

export interface CreateAdventureBody {
  name: string;
  mode?: string;
  theme?: string;
  character_id?: string;
  campaign_id?: string;
  include_faerun?: boolean;
  outline?: string;
}

export interface CreateSessionBody {
  character_id: string;
  adventure_id: string;
  name?: string;
  include_faerun?: boolean;
}

export interface SpellConfirmation {
  requested: string;
  suggested: string;
  spell_name: string;
  free_use?: boolean;
}

export interface ReactionPrompt {
  kind: string;
  prompt?: string;
  target?: string;
}

export interface ChatResult {
  response: string;
  sources: Source[];
  character: Record<string, unknown>;
  spell_confirmation?: SpellConfirmation;
  reaction_prompt?: ReactionPrompt | null;
  lonelog_lines?: string[];
  adventure_complete?: boolean;
  next_adventure?: NextAdventure | null;
  player_progress?: PlayerProgress;
  combat_state?: CombatStateSnapshot;
}

export interface Shortcut {
  id: string;
  label: string;
  kind: string;
}

export interface Oracle {
  id: string;
  label: string;
  kind: string;
  help?: string;
}

export interface Source {
  source_label?: string;
  page?: string;
  printed_page?: string;
  pdf_page?: string;
  text?: string;
}

export interface BootstrapCampaignBody {
  character_id: string;
  mode?: 'freeform' | 'module';
  theme: string;
  include_faerun?: boolean;
  campaign_name?: string;
}

export interface BootstrapCampaignResult {
  session_id: string;
  campaign_id: string;
  adventure_id: string;
  opening_scene: string;
  counts: { npcs: number; locations: number };
}

export interface BootstrapAdventureBody {
  campaign_id: string;
  character_id: string;
  mode?: 'freeform' | 'module';
  theme?: string;
  include_faerun?: boolean;
  adventure_name?: string;
  auto_continue?: boolean;
}

export interface GenerateCampaignBody {
  character_id?: string;
  mode?: 'freeform' | 'module';
  theme: string;
  adventure_count?: number;
  include_faerun?: boolean;
  campaign_name?: string;
  bootstrap_first?: boolean;
}

export interface GenerateCampaignResult {
  campaign_id: string;
  adventure_ids: string[];
  session_id?: string;
  adventure_id?: string;
  opening_scene?: string;
  counts: { adventures: number; npcs: number; locations: number };
}

export interface AuditEvent {
  ts?: string;
  session_id?: string;
  turn_id?: string;
  event: string;
  source?: string;
  detail?: Record<string, unknown>;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  diff?: Record<string, unknown>;
}

export interface ResourceDraftStat {
  stat: 'health' | 'morale' | 'supplies';
  cards: string[];
  pair_sum: number;
  base: number;
  needs_bonus: boolean;
  card_values: number[];
}

export interface ResourceDraft {
  cards_by_stat: Record<string, string[]>;
  pending_bonus: string[];
  base_stats: { health: number; morale: number; supplies: number };
  final_stats?: { health: number; morale: number; supplies: number };
  stats: ResourceDraftStat[];
  remaining?: number;
  draft?: Record<string, unknown>;
}

export type ResourceDraftResponse = ResourceDraft & {
  draw_summary?: string;
  bonus_card?: string;
  draft?: Record<string, unknown>;
};

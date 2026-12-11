import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { m, AnimatePresence } from '../../lib/framer';
import { MessageSquare, Swords, UserRound, Wrench } from 'lucide-react';
import type { ChatMessage, PlayerProgress, SpellConfirmation } from '../../api/client';
import type { Character } from '../../types';
import PlayCharacterSidebar from '../../components/play/PlayCharacterSidebar';
import PlayToolsPanel from '../../components/play/PlayToolsPanel';
import SessionRecapCard from '../../components/play/SessionRecapCard';
import WorldRosterPanel from '../../components/play/WorldRosterPanel';
import ListLoading from '../../components/ui/ListLoading';
import { fadeUp } from '../../components/ui/motion';
import { displayLabel } from '../../lib/displayText';
import AnimatedPage from '../../components/ui/AnimatedPage';
import ChatMarkdown from '../../components/play/ChatMarkdown';
import ErrorBoundary from '../../components/ui/ErrorBoundary';
import { getGamePlayConfig } from '../../games/play/registry';
import type { DiceModalState, PlayState, SpellCastModalState } from './playState';
import type { JournalEntity } from '../../api/client';
import DiceRollModal from '../../components/play/DiceRollModal';
import SpellCastModal from '../../components/play/SpellCastModal';
import SegmentedControl from '../../components/ui/forms/SegmentedControl';
import { useViewport } from '../../hooks/useViewport';

type PlayPane = 'chat' | 'sheet' | 'tools';
type TabletSide = 'sheet' | 'tools';

function keyedChatMessages(messages: ChatMessage[]) {
  const seen = new Map<string, number>();
  return messages.map((msg) => {
    const id = `${msg.role}\u0000${msg.content}`;
    const count = (seen.get(id) ?? 0) + 1;
    seen.set(id, count);
    return { msg, key: `${count}\u0000${id}` };
  });
}

function rosterProps(world: PlayState['world'], worldLoading: boolean, worldError: boolean) {
  return {
    npcs: world?.npcs ?? [],
    locations: world?.locations ?? [],
    loading: Boolean(worldLoading && !world),
    error: Boolean(worldError && !world),
  };
}

function storyStage(playerProgress: PlayerProgress | null) {
  return playerProgress?.stage?.trim() ?? '';
}

function completedBeats(playerProgress: PlayerProgress | null, stage: string) {
  return (playerProgress?.completed_beats ?? []).filter((beat) => beat.trim() !== stage);
}

interface Props {
  state: PlayState;
  bottomRef: React.RefObject<HTMLDivElement | null>;
  onBegin: () => void;
  onInputChange: (value: string) => void;
  onSend: () => void;
  onConfirmSpellCast: () => void;
  onCancelSpellCast: () => void;
  onRunOracle: (id: string) => void;
  onRunShortcut: (id: string) => void;
  onStartNextAdventure: () => void;
  onDiceModalUpdate: (patch: Partial<DiceModalState>) => void;
  onDiceModalSubmit: (preRolled?: number[]) => void;
  onDiceModalClose: () => void;
  onSpellCastModalUpdate: (patch: Partial<SpellCastModalState>) => void;
  onSpellCastModalSubmit: () => void;
  onSpellCastModalClose: () => void;
  onJourneyApply: (index: number) => Promise<{ summary?: string; item_error?: string | null }>;
  onJourneyDrawItem: (index: number) => Promise<{ item_error?: string | null }>;
  onJourneyFinish: () => Promise<void>;
  onJourneyDiscard: () => Promise<void>;
  onJourneyMarkItemSpent?: (card: string) => Promise<void>;
  onJourneyStartCombat: (index: number) => Promise<void>;
  onDragonkeepAction: (action: string) => Promise<void>;
  onDragonkeepInit: () => Promise<void>;
  onBrambletrekCombatAction: (action: string, handIndex?: number) => Promise<void>;
  onCombatAction: (action: string, targetId?: string) => Promise<void>;
  onRebuildSheet?: () => void;
  onToggleHeroicInspiration?: (next: boolean) => void;
  onConfirmReaction?: () => void;
  onDeclineReaction?: () => void;
  onStoryModeChange: (mode: 'player' | 'ai_narrator') => void;
}

export default function PlaySessionView({
  state,
  bottomRef,
  onBegin,
  onInputChange,
  onSend,
  onConfirmSpellCast,
  onCancelSpellCast,
  onRunOracle,
  onRunShortcut,
  onStartNextAdventure,
  onDiceModalUpdate,
  onDiceModalSubmit,
  onDiceModalClose,
  onSpellCastModalUpdate,
  onSpellCastModalSubmit,
  onSpellCastModalClose,
  onJourneyApply,
  onJourneyDrawItem,
  onJourneyFinish,
  onJourneyDiscard,
  onJourneyMarkItemSpent,
  onJourneyStartCombat,
  onDragonkeepAction,
  onDragonkeepInit,
  onBrambletrekCombatAction,
  onCombatAction,
  onRebuildSheet,
  onToggleHeroicInspiration,
  onConfirmReaction,
  onDeclineReaction,
  onStoryModeChange,
}: Props) {
  const {
    sessionLoaded,
    loadError,
    messages,
    loading,
    beginning,
    beginError,
    character,
    characterId,
    characterSummary,
    input,
    chatError,
    spellConfirm,
    oracles,
    shortcuts,
    lonelog,
    auditEvents,
    sources,
    journalEntities,
    recap,
    recapLoading,
    world,
    worldLoading,
    worldError,
    playerProgress,
    adventureComplete,
    nextAdventure,
    startingNext,
    campaignId,
    combatState,
    storyMode,
    brambletrekCombat,
    diceModal,
    spellCastModal,
    sheetUpdating,
    queuedCount,
    pendingJourney,
    dragonkeep,
    sessionId,
  } = state;

  const activeAdventure = String(character?.active_adventure ?? '');

  const gameId = character?.game_id ?? 'dnd5e';
  const playConfig = getGamePlayConfig(gameId);
  const panes = usePlayPanes(state.sessionLoaded, brambletrekCombat?.status === 'active');

  return (
    <AnimatedPage className="flex-1 min-h-0 h-full flex flex-col gap-2 overflow-hidden">
      <PlaySessionLayout
        viewport={panes.viewport}
        showSheet={panes.showSheet}
        showChat={panes.showChat}
        showTools={panes.showTools}
        tabletSide={panes.tabletSide}
        phonePane={panes.phonePane}
        onTabletSide={panes.setTabletSide}
        onPhonePane={panes.setPhonePane}
        combatPrompt={
          panes.viewport === 'phone' && brambletrekCombat?.status === 'active' && panes.phonePane !== 'tools' ? (
            <OpenCombatBanner onOpen={() => panes.setPhonePane('tools')} />
          ) : null
        }
        sheet={
          <PlayCharacterPanel
            character={character}
            characterId={characterId}
            characterSummary={characterSummary}
            playerProgress={playerProgress}
            world={world}
            worldLoading={worldLoading}
            worldError={worldError}
            onRebuildSheet={onRebuildSheet}
            onToggleHeroicInspiration={onToggleHeroicInspiration}
            onMarkItemSpent={onJourneyMarkItemSpent}
          />
        }
        chat={
          <main className="panel-glow flex flex-col min-h-0 overflow-hidden flex-1">
            <PlayChatArea
              sessionLoaded={sessionLoaded}
              loadError={loadError}
              messages={messages}
              loading={loading}
              beginning={beginning}
              beginError={beginError}
              onBegin={onBegin}
              journalEntities={journalEntities}
              recap={recap}
              recapLoading={recapLoading}
              bottomRef={bottomRef}
              adventureComplete={adventureComplete}
              nextAdventure={nextAdventure}
              playerProgress={playerProgress}
              startingNext={startingNext}
              campaignId={campaignId}
              onStartNextAdventure={onStartNextAdventure}
            />
            <PlayChatInput
              input={input}
              loading={loading}
              sheetUpdating={sheetUpdating}
              queuedCount={queuedCount}
              chatError={chatError}
              spellConfirm={spellConfirm}
              onInputChange={onInputChange}
              onSend={onSend}
              onConfirmSpellCast={onConfirmSpellCast}
              onCancelSpellCast={onCancelSpellCast}
              reactionPrompt={state.reactionPrompt}
              onConfirmReaction={onConfirmReaction}
              onDeclineReaction={onDeclineReaction}
            />
          </main>
        }
        tools={
          <PlayToolsPanel
            gameId={gameId}
            sessionId={sessionId}
            characterId={characterId}
            pendingJourney={pendingJourney}
            dragonkeep={dragonkeep}
            activeAdventure={activeAdventure}
            oracles={oracles}
            shortcuts={shortcuts}
            lonelog={lonelog}
            auditEvents={auditEvents}
            sources={sources}
            loading={loading}
            combatState={combatState}
            brambletrekCombat={brambletrekCombat}
            storyMode={storyMode}
            onStoryModeChange={onStoryModeChange}
            onRunOracle={onRunOracle}
            onRunShortcut={onRunShortcut}
            onJourneyApply={onJourneyApply}
            onJourneyDrawItem={onJourneyDrawItem}
            onJourneyFinish={onJourneyFinish}
            onJourneyDiscard={onJourneyDiscard}
            onJourneyStartCombat={onJourneyStartCombat}
            onDragonkeepAction={onDragonkeepAction}
            onDragonkeepInit={onDragonkeepInit}
            onBrambletrekCombatAction={onBrambletrekCombatAction}
            onCombatAction={onCombatAction}
            sheetReady={sessionLoaded && Boolean(character)}
          />
        }
      />

      <AnimatePresence>
        {diceModal && character && playConfig.usesDiceModal && (
          <DiceRollModal
            modal={diceModal}
            abilityScores={character.ability_scores ?? {}}
            saveProficiencies={character.save_proficiencies ?? []}
            level={character.level}
            onUpdate={onDiceModalUpdate}
            onSubmit={onDiceModalSubmit}
            onClose={onDiceModalClose}
          />
        )}
        {spellCastModal && character && (
          <SpellCastModal
            modal={spellCastModal}
            character={character}
            onUpdate={onSpellCastModalUpdate}
            onSubmit={onSpellCastModalSubmit}
            onClose={onSpellCastModalClose}
          />
        )}
      </AnimatePresence>
    </AnimatedPage>
  );
}

function phoneCombatAdjustment(phoneReady: boolean, combatActive: boolean, combatOpenedTools: boolean) {
  // A fight starts on the phone: show Tools so the Combat tab is right there.
  if (phoneReady && combatActive && !combatOpenedTools) return 'open';
  if (phoneReady && !combatActive && combatOpenedTools) return 'close';
  return 'keep';
}

function paneVisibility(viewport: ReturnType<typeof useViewport>, tabletSide: TabletSide, phonePane: PlayPane) {
  const desktop = viewport === 'desktop';
  const tablet = viewport === 'tablet';
  const phone = viewport === 'phone';
  return {
    showSheet: desktop || (tablet && tabletSide === 'sheet') || (phone && phonePane === 'sheet'),
    showChat: !phone || phonePane === 'chat',
    showTools: desktop || (tablet && tabletSide === 'tools') || (phone && phonePane === 'tools'),
  };
}

function usePlayPanes(sessionLoaded: boolean, combatActive: boolean) {
  const viewport = useViewport();
  const [phonePane, setPhonePane] = useState<PlayPane>('chat');
  const [tabletSide, setTabletSide] = useState<TabletSide>('tools');
  const [combatOpenedTools, setCombatOpenedTools] = useState(false);
  const phoneReady = sessionLoaded && viewport === 'phone';
  const combatAdjustment = phoneCombatAdjustment(phoneReady, combatActive, combatOpenedTools);
  if (combatAdjustment === 'open') {
    setCombatOpenedTools(true);
    setPhonePane('tools');
  } else if (combatAdjustment === 'close') {
    setCombatOpenedTools(false);
  }

  return {
    viewport,
    phonePane,
    tabletSide,
    setPhonePane,
    setTabletSide,
    ...paneVisibility(viewport, tabletSide, phonePane),
  };
}

function PlaySessionLayout({
  viewport,
  showSheet,
  showChat,
  showTools,
  tabletSide,
  phonePane,
  onTabletSide,
  onPhonePane,
  combatPrompt,
  sheet,
  chat,
  tools,
}: {
  viewport: ReturnType<typeof useViewport>;
  showSheet: boolean;
  showChat: boolean;
  showTools: boolean;
  tabletSide: TabletSide;
  phonePane: PlayPane;
  onTabletSide: (value: TabletSide) => void;
  onPhonePane: (value: PlayPane) => void;
  combatPrompt: ReactNode;
  sheet: ReactNode;
  chat: ReactNode;
  tools: ReactNode;
}) {
  const columns = viewport === 'desktop' ? 'grid-cols-12' : viewport === 'tablet' ? 'grid-cols-2' : 'grid-cols-1';
  return (
    <>
      <div className={`flex-1 min-h-0 grid gap-3 overflow-hidden ${columns}`}>
        {viewport === 'desktop' && showSheet && <div className="col-span-3 min-h-0 flex flex-col">{sheet}</div>}
        {viewport === 'phone' && showSheet && <div className="min-h-0 flex flex-col">{sheet}</div>}
        {showChat && (
          <div className={`min-h-0 flex flex-col ${viewport === 'desktop' ? 'col-span-5' : ''}`}>
            {combatPrompt}
            {chat}
          </div>
        )}
        {viewport === 'tablet' && (
          <div className="min-h-0 flex flex-col gap-2">
            <SegmentedControl
              value={tabletSide}
              onChange={(value) => onTabletSide(value as TabletSide)}
              options={[
                { value: 'sheet', label: 'Character' },
                { value: 'tools', label: 'Tools' },
              ]}
            />
            <div className="flex-1 min-h-0 flex flex-col">{tabletSide === 'sheet' ? sheet : tools}</div>
          </div>
        )}
        {viewport !== 'tablet' && showTools && (
          <div className={`min-h-0 flex flex-col ${viewport === 'desktop' ? 'col-span-4' : ''}`}>{tools}</div>
        )}
      </div>
      {viewport === 'phone' && <PlayPaneBar active={phonePane} onChange={onPhonePane} />}
    </>
  );
}

function OpenCombatBanner({ onOpen }: { onOpen: () => void }) {
  return (
    <div className="shrink-0 flex items-center justify-between gap-2 rounded-lg border border-border bg-panel/80 px-3 py-2 mb-2">
      <span className="text-[11px] text-muted leading-relaxed">Combat is in progress.</span>
      <button
        type="button"
        className="text-[11px] text-accent hover:underline shrink-0 inline-flex items-center gap-1"
        onClick={onOpen}
      >
        <Swords className="w-3.5 h-3.5" />
        Open combat
      </button>
    </div>
  );
}

function PlayPaneBar({ active, onChange }: { active: PlayPane; onChange: (pane: PlayPane) => void }) {
  const panes: { id: PlayPane; label: string; icon: typeof MessageSquare }[] = [
    { id: 'chat', label: 'Chat', icon: MessageSquare },
    { id: 'sheet', label: 'Character', icon: UserRound },
    { id: 'tools', label: 'Tools', icon: Wrench },
  ];
  return (
    <div className="shrink-0 grid grid-cols-3 rounded-xl border border-border bg-panel/80">
      {panes.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          className={`min-h-12 inline-flex flex-col items-center justify-center gap-0.5 text-[11px] ${
            active === id ? 'text-accent' : 'text-muted'
          }`}
          onClick={() => onChange(id)}
        >
          <Icon size={18} />
          {label}
        </button>
      ))}
    </div>
  );
}

function CharacterPanelLinks({
  character,
  characterId,
  onRebuildSheet,
}: {
  character: Character | null;
  characterId: string;
  onRebuildSheet?: () => void;
}) {
  const showRebuild = Boolean(onRebuildSheet) && Boolean(characterId);
  const showSheet = Boolean(character) && Boolean(characterId);
  return (
    <div className="flex items-center gap-2 shrink-0">
      {showRebuild && onRebuildSheet && (
        <button
          type="button"
          className="text-[10px] text-accent/80 hover:text-accent hover:underline"
          onClick={onRebuildSheet}
        >
          Rebuild sheet
        </button>
      )}
      {showSheet && (
        <Link
          to={`/characters/${characterId}`}
          className="text-[10px] text-accent/80 hover:text-accent hover:underline"
        >
          Full sheet
        </Link>
      )}
    </div>
  );
}

function StorySoFar({ playerProgress }: { playerProgress: PlayerProgress | null }) {
  const stage = storyStage(playerProgress);
  const completed = completedBeats(playerProgress, stage);
  const adventureComplete = Boolean(playerProgress?.adventure_complete);
  const stageText = playerProgress?.stage;
  return (
    <div className="rounded-lg border border-border bg-bg/40 p-3 space-y-2 shrink-0">
      <p className="section-heading">Story so far</p>
      {adventureComplete ? (
        <p className="text-sm text-accent">Adventure complete.</p>
      ) : stageText ? (
        <p className="text-sm text-muted">{stageText}</p>
      ) : (
        <p className="text-sm text-muted italic">Play to discover what happens next.</p>
      )}
      {completed.length > 0 ? (
        <ul className="text-xs text-gray-300 space-y-1 list-disc list-inside">
          {completed.map((beat) => (
            <li key={beat}>{beat}</li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted italic">No beats completed yet.</p>
      )}
      <p className="text-[10px] text-muted leading-relaxed">The DM knows more than you see here.</p>
    </div>
  );
}

function PlayCharacterPanel({
  character,
  characterId,
  characterSummary,
  playerProgress,
  world,
  worldLoading,
  worldError,
  onRebuildSheet,
  onToggleHeroicInspiration,
  onMarkItemSpent,
}: {
  character: Character | null;
  characterId: string;
  characterSummary: Record<string, unknown>;
  playerProgress: PlayerProgress | null;
  world: PlayState['world'];
  worldLoading: boolean;
  worldError: boolean;
  onRebuildSheet?: () => void;
  onToggleHeroicInspiration?: (next: boolean) => void;
  onMarkItemSpent?: (card: string) => Promise<void>;
}) {
  return (
    <aside className="panel-glow overflow-y-auto p-3 flex flex-col gap-3 min-h-0 flex-1">
      <div className="flex items-center justify-between gap-2 shrink-0">
        <h2 className="section-heading">Character</h2>
        <CharacterPanelLinks character={character} characterId={characterId} onRebuildSheet={onRebuildSheet} />
      </div>
      {character ? (
        <PlayCharacterSidebar
          character={character}
          summary={characterSummary}
          onToggleHeroicInspiration={onToggleHeroicInspiration}
          onMarkItemSpent={onMarkItemSpent ? (card) => void onMarkItemSpent(card) : undefined}
        />
      ) : (
        <p className="text-sm text-muted">Loading…</p>
      )}
      <StorySoFar playerProgress={playerProgress} />
      <WorldRosterPanel {...rosterProps(world, worldLoading, worldError)} />
    </aside>
  );
}

function PlayChatArea({
  sessionLoaded,
  loadError,
  messages,
  loading,
  beginning,
  beginError,
  onBegin,
  journalEntities,
  recap,
  recapLoading,
  bottomRef,
  adventureComplete,
  nextAdventure,
  playerProgress,
  startingNext,
  campaignId,
  onStartNextAdventure,
}: {
  sessionLoaded: boolean;
  loadError: string;
  messages: ChatMessage[];
  loading: boolean;
  beginning: boolean;
  beginError: string;
  onBegin: () => void;
  journalEntities: JournalEntity[];
  recap: PlayState['recap'];
  recapLoading: boolean;
  bottomRef: React.RefObject<HTMLDivElement | null>;
  adventureComplete: boolean;
  nextAdventure: { id: string; name: string } | null;
  playerProgress: PlayerProgress | null;
  startingNext: boolean;
  campaignId: string;
  onStartNextAdventure: () => void;
}) {
  if (!sessionLoaded) {
    return (
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-4 scroll-smooth min-h-0">
        <div className="flex flex-col items-center justify-center h-full min-h-[12rem]">
          <ListLoading />
        </div>
      </div>
    );
  }
  if (loadError) {
    return (
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-4 scroll-smooth min-h-0">
        <div className="flex flex-col items-center justify-center h-full min-h-[12rem] text-center px-6">
          <p className="text-sm text-danger rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 max-w-md">
            {loadError}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto px-3 py-3 space-y-4 scroll-smooth min-h-0">
      <>
        {(recapLoading || (recap?.text && messages.length > 0)) && (
          <SessionRecapCard text={recap?.text || ''} loading={recapLoading} />
        )}
        <ChatReadyPrompt
          show={messages.length === 0 && !loading && !beginning}
          beginError={beginError}
          onBegin={onBegin}
        />
        <ChatBeginning show={beginning} />
        <AdventureCompleteBanner
          show={adventureComplete}
          playerProgress={playerProgress}
          nextAdventure={nextAdventure}
          startingNext={startingNext}
          campaignId={campaignId}
          onStartNextAdventure={onStartNextAdventure}
        />
        <AnimatePresence initial={false}>
          {keyedChatMessages(messages).map(({ msg, key }) => (
            <m.div
              key={key}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25 }}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[92%] rounded-xl px-4 py-3 ${
                  msg.role === 'user'
                    ? 'bg-accent/15 border border-accent/25 text-gray-100'
                    : 'bg-bg/80 border border-border border-l-2 border-l-accent/60'
                }`}
              >
                {msg.role === 'assistant' && (
                  <div className="text-[10px] uppercase tracking-wider text-accent/70 mb-1.5 font-medium">DM</div>
                )}
                <ErrorBoundary key={key}>
                  <ChatMarkdown content={msg.content} entities={journalEntities} />
                </ErrorBoundary>
              </div>
            </m.div>
          ))}
        </AnimatePresence>
        {loading &&
          !(messages[messages.length - 1]?.role === 'assistant' && messages[messages.length - 1]?.content) && (
            <m.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex justify-start">
              <div className="rounded-xl px-4 py-3 bg-bg/80 border border-border border-l-2 border-l-accent/60">
                <p className="text-sm text-muted animate-pulse">DM is thinking…</p>
              </div>
            </m.div>
          )}
        <div ref={bottomRef} />
      </>
    </div>
  );
}

function ChatReadyPrompt({ show, beginError, onBegin }: { show: boolean; beginError: string; onBegin: () => void }) {
  if (!show) return null;
  return (
    <m.div
      variants={fadeUp}
      initial="initial"
      animate="animate"
      className="flex flex-col items-center justify-center h-full min-h-[12rem] text-center px-6"
    >
      <Swords className="text-accent/40 mb-4" size={36} />
      <p className="display-title text-lg">Ready to begin</p>
      <p className="text-sm text-muted mt-2 max-w-md mb-5">
        The DM will write the opening scene and drop you into the action.
      </p>
      {beginError && (
        <p className="text-sm text-danger rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 mb-4 max-w-md">
          {beginError}
        </p>
      )}
      <button type="button" className="btn-primary px-6 py-2.5" onClick={onBegin}>
        Begin adventure
      </button>
    </m.div>
  );
}

function ChatBeginning({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <m.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="flex flex-col items-center justify-center min-h-[12rem] text-center px-6"
    >
      <Swords className="text-accent/40 mb-4 animate-pulse" size={36} />
      <p className="display-title text-lg">Setting the scene…</p>
      <p className="text-sm text-muted mt-2">Writing the opening scene (30-60 s)</p>
    </m.div>
  );
}

function AdventureCompleteBanner({
  show,
  playerProgress,
  nextAdventure,
  startingNext,
  campaignId,
  onStartNextAdventure,
}: {
  show: boolean;
  playerProgress: PlayerProgress | null;
  nextAdventure: { id: string; name: string } | null;
  startingNext: boolean;
  campaignId: string;
  onStartNextAdventure: () => void;
}) {
  if (!show) return null;
  const beats = playerProgress?.completed_beats ?? [];
  return (
    <m.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-xl border border-accent/30 bg-accent/10 px-4 py-4 space-y-3"
    >
      <p className="font-display text-lg text-accent">Adventure complete</p>
      {beats.length > 0 && (
        <ul className="text-sm text-gray-300 space-y-1 list-disc list-inside">
          {beats.map((beat) => (
            <li key={beat}>{beat}</li>
          ))}
        </ul>
      )}
      {nextAdventure ? (
        <button type="button" className="btn-primary text-sm" onClick={onStartNextAdventure} disabled={startingNext}>
          {startingNext ? 'Starting next adventure…' : `Start: ${nextAdventure.name}`}
        </button>
      ) : campaignId ? (
        <Link to={`/campaigns/${campaignId}`} className="text-sm text-accent hover:underline">
          View campaign adventures
        </Link>
      ) : null}
    </m.div>
  );
}

function reactionPromptText(prompt: string | undefined, target: string | undefined) {
  if (prompt) return prompt;
  const targetNote = target ? ` (${target})` : '';
  return `A reaction is available${targetNote}. Do you want to use it?`;
}

function chatInputPlaceholder(busy: boolean) {
  return busy ? 'Queue the next message…' : 'What do you do?';
}

function chatSendLabel(busy: boolean) {
  return busy ? 'Queue' : 'Send';
}

function queueStatusText(loading: boolean, queuedCount: number) {
  const lead = loading
    ? 'The DM is still writing. You can queue the next message.'
    : 'Finishing the last reply. Your message is queued.';
  return queuedCount > 0 ? `${lead} ${queuedCount} waiting.` : lead;
}

function ReactionPromptCard({
  prompt,
  target,
  loading,
  onConfirm,
  onDecline,
}: {
  prompt?: string;
  target?: string;
  loading: boolean;
  onConfirm?: () => void;
  onDecline?: () => void;
}) {
  return (
    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
      <p className="text-muted mb-2">{reactionPromptText(prompt, target)}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary text-xs" onClick={onConfirm} disabled={loading}>
          Use reaction
        </button>
        <button type="button" className="btn-ghost text-xs" onClick={onDecline} disabled={loading}>
          Save it
        </button>
      </div>
    </div>
  );
}

function SpellConfirmCard({
  spellConfirm,
  loading,
  onConfirm,
  onCancel,
}: {
  spellConfirm: SpellConfirmation;
  loading: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const freeNote = spellConfirm.free_use ? ' Magic Initiate free cast, no slot.' : '';
  const freeLabel = spellConfirm.free_use ? ' (free)' : '';
  return (
    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
      <p className="text-muted mb-2">
        Cast <span className="font-semibold text-gray-100">{displayLabel(spellConfirm.suggested)}</span> (you wrote “
        {displayLabel(spellConfirm.requested)}”)?{freeNote}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary text-xs" onClick={onConfirm} disabled={loading}>
          Cast {displayLabel(spellConfirm.suggested)}
          {freeLabel}
        </button>
        <button type="button" className="btn-ghost text-xs" onClick={onCancel} disabled={loading}>
          No, narrative only
        </button>
      </div>
    </div>
  );
}

function PlayChatInput({
  input,
  loading,
  sheetUpdating,
  queuedCount,
  chatError,
  spellConfirm,
  onInputChange,
  onSend,
  onConfirmSpellCast,
  onCancelSpellCast,
  reactionPrompt,
  onConfirmReaction,
  onDeclineReaction,
}: {
  input: string;
  loading: boolean;
  sheetUpdating: boolean;
  queuedCount: number;
  chatError: string;
  spellConfirm: SpellConfirmation | null;
  onInputChange: (value: string) => void;
  onSend: () => void;
  onConfirmSpellCast: () => void;
  onCancelSpellCast: () => void;
  reactionPrompt?: import('../../api/client').ReactionPrompt | null;
  onConfirmReaction?: () => void;
  onDeclineReaction?: () => void;
}) {
  const busy = loading || sheetUpdating;
  const showQueue = loading || queuedCount > 0;
  const showSheetUpdate = sheetUpdating && !loading;
  return (
    <div className="border-t border-border p-3 space-y-2 shrink-0 bg-panel/50">
      {chatError && (
        <p className="text-sm text-danger rounded-lg border border-danger/30 bg-danger/10 px-3 py-2">{chatError}</p>
      )}
      {reactionPrompt && (
        <ReactionPromptCard
          prompt={reactionPrompt.prompt}
          target={reactionPrompt.target}
          loading={loading}
          onConfirm={onConfirmReaction}
          onDecline={onDeclineReaction}
        />
      )}
      {spellConfirm && (
        <SpellConfirmCard
          spellConfirm={spellConfirm}
          loading={loading}
          onConfirm={onConfirmSpellCast}
          onCancel={onCancelSpellCast}
        />
      )}
      <div className="flex gap-2">
        <input
          className="input flex-1 py-2.5 text-base"
          value={input}
          onChange={(e) => onInputChange(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && onSend()}
          placeholder={chatInputPlaceholder(busy)}
          aria-label="Message to the DM"
        />
        <button type="button" className="btn-primary px-5 py-2.5 shrink-0" onClick={onSend} disabled={!input.trim()}>
          {chatSendLabel(busy)}
        </button>
      </div>
      {showQueue && <p className="text-xs text-muted">{queueStatusText(loading, queuedCount)}</p>}
      {showSheetUpdate && <p className="text-xs text-muted">Updating sheet in the background…</p>}
    </div>
  );
}

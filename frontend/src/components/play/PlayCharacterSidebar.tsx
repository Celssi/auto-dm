import type { BrambletrekCharacter, Character } from '../../types';
import { displayLabel, EMPTY_FIELD } from '../../lib/displayText';
import GlossaryTip, { GlossaryTagList } from '../ui/GlossaryTip';
import HelpTip, { LabelWithTip } from '../ui/HelpTip';
import { getGameCharacterConfig } from '../../games/registry';
import {
  computeAcDetails,
  formatAbilityMod,
  formatMod,
  initiativeMod,
  passivePerception,
  proficiencyBonus,
  saveBonus,
  skillBonus,
  spellSaveDc,
} from '../../games/dnd5e/character-sheet/sheetUtils';
import { STAT_COLORS, brambletrekSummaryLine, statPercent } from '../../games/brambletrek/sheetUtils';

interface Props {
  character: Character;
  summary?: Record<string, unknown>;
  gameId?: string;
  onToggleHeroicInspiration?: (next: boolean) => void;
  onMarkItemSpent?: (card: string) => void;
}

function StatPill({ label, value, tipId }: { label: string; value: string; tipId?: string }) {
  return (
    <div className="rounded-md border border-border bg-bg/60 px-2 py-1.5 text-center min-w-[3.5rem]">
      {tipId ? (
        <HelpTip id={tipId} name={label}>
          <div className="text-[10px] uppercase tracking-wide text-muted cursor-help underline decoration-dotted decoration-muted/50">
            {label}
          </div>
        </HelpTip>
      ) : (
        <div className="text-[10px] uppercase tracking-wide text-muted">{label}</div>
      )}
      <div className="text-sm font-semibold text-gray-100">{value}</div>
    </div>
  );
}

export default function PlayCharacterSidebar({
  character: c,
  summary,
  gameId,
  onToggleHeroicInspiration,
  onMarkItemSpent,
}: Props) {
  const resolvedGameId = gameId ?? String(c.game_id || 'dnd5e');
  const config = getGameCharacterConfig(resolvedGameId);

  if (config.id === 'brambletrek') {
    return (
      <BrambletrekPlaySidebar
        character={c as unknown as BrambletrekCharacter}
        summary={summary}
        onMarkItemSpent={onMarkItemSpent}
      />
    );
  }

  return <DndPlaySidebar character={c} summary={summary} onToggleHeroicInspiration={onToggleHeroicInspiration} />;
}

function DndPlaySidebar({
  character: c,
  summary,
  onToggleHeroicInspiration,
}: {
  character: Character;
  summary?: Record<string, unknown>;
  onToggleHeroicInspiration?: (next: boolean) => void;
}) {
  return (
    <div className="space-y-2 text-sm">
      <DndIdentity character={c} />
      <DndHitPoints character={c} />
      <DndConditions character={c} />
      <DndCombatPills character={c} />
      <DndResources character={c} summary={summary} onToggleHeroicInspiration={onToggleHeroicInspiration} />
      <DndSpellSlots character={c} summary={summary} />
      <DndGear character={c} />
      <DndAbilities character={c} />
      <DndKeySkills character={c} />
      <DndSpellList character={c} />
    </div>
  );
}

function dndClassLine(c: Character) {
  const classLine = c.classes?.length
    ? c.classes.map((e) => `${displayLabel(e.class_name)} ${e.level}`).join(' · ')
    : `${displayLabel(c.class_name) || EMPTY_FIELD} ${c.level || 1}`;
  return c.subclass ? `${classLine} (${displayLabel(c.subclass)})` : classLine;
}

function DndIdentity({ character: c }: { character: Character }) {
  return (
    <div>
      <h3 className="font-semibold text-accent leading-tight">{c.name || 'Unnamed'}</h3>
      <p className="text-xs text-muted mt-0.5">
        {displayLabel(c.species) || EMPTY_FIELD} · {dndClassLine(c)}
      </p>
      {c.background && <p className="text-xs text-muted/80">{displayLabel(c.background)}</p>}
    </div>
  );
}

function DndHitPoints({ character: c }: { character: Character }) {
  const hpPct = c.max_hp ? Math.min(100, Math.round((c.hp / c.max_hp) * 100)) : 0;
  const hpColor = hpPct > 50 ? 'bg-emerald-500' : hpPct > 25 ? 'bg-amber-500' : 'bg-red-500';
  return (
    <div>
      <div className="flex justify-between text-xs mb-1">
        <span className="text-muted">Hit Points</span>
        <span className="font-medium">
          {c.hp ?? 0} / {c.max_hp ?? 0}
        </span>
      </div>
      <div className="h-2 rounded-full bg-bg overflow-hidden border border-border">
        <div className={`h-full ${hpColor} transition-[width]`} style={{ width: `${hpPct}%` }} />
      </div>
    </div>
  );
}

function DndConditions({ character: c }: { character: Character }) {
  const items = (c.conditions || []).map((item) => String(item).trim()).filter(Boolean);
  return (
    <div>
      <LabelWithTip id="conditions" label="Conditions" />
      {items.length ? (
        <div className="mt-1">
          <GlossaryTagList items={items} />
        </div>
      ) : (
        <p className="text-xs text-muted mt-0.5">None</p>
      )}
    </div>
  );
}

function DndCombatPills({ character: c }: { character: Character }) {
  const hitDiceMax = Number(c.hit_dice_max ?? c.level ?? 1);
  const hitDiceSpent = Number(c.hit_dice_spent ?? 0);
  const spellDc = spellSaveDc(c);
  return (
    <div className="flex flex-wrap gap-1.5">
      <StatPill label="AC" value={String(computeAcDetails(c).ac)} tipId="armor-class" />
      <StatPill label="Init" value={formatMod(initiativeMod(c))} tipId="initiative" />
      <StatPill label="Speed" value={`${c.speed_effective ?? c.speed ?? 30}`} tipId="speed" />
      <StatPill label="PP" value={String(passivePerception(c))} tipId="passive-perception" />
      <StatPill label="HD" value={`${hitDiceMax - hitDiceSpent}d${c.hit_die ?? 8}`} tipId="hit-dice" />
      {spellDc != null && <StatPill label="Spell DC" value={String(spellDc)} />}
    </div>
  );
}

function formatCurrency(currency?: Record<string, number>) {
  const order = ['pp', 'gp', 'ep', 'sp', 'cp'] as const;
  const parts = order
    .map((key) => {
      const n = Number(currency?.[key] ?? 0);
      return n ? `${n} ${key}` : '';
    })
    .filter(Boolean);
  return parts.join(', ') || '0 gp';
}

function DndResources({
  character: c,
  summary,
  onToggleHeroicInspiration,
}: {
  character: Character;
  summary?: Record<string, unknown>;
  onToggleHeroicInspiration?: (next: boolean) => void;
}) {
  const paladinLevel = Number(
    (c.classes || []).find((entry) => String(entry.class_name || '').toLowerCase() === 'paladin')?.level ??
      (String(c.class_name || '').toLowerCase() === 'paladin' ? c.level : 0),
  );
  const lohMax = Number(summary?.lay_on_hands_max ?? (paladinLevel > 0 ? paladinLevel * 5 : 0));
  const loh = Number(c.lay_on_hands_remaining ?? (lohMax > 0 ? lohMax : -1));
  const effects = Array.isArray(c.active_effects) ? (c.active_effects as Array<Record<string, unknown>>) : [];
  return (
    <div className="rounded-md border border-border bg-bg/40 p-2 space-y-1">
      <div className="text-[10px] uppercase tracking-wide text-muted">Focus</div>
      <p className="text-xs text-gray-200">
        Heroic Inspiration:{' '}
        <button
          type="button"
          className="font-medium hover:text-accent"
          onClick={() => onToggleHeroicInspiration?.(!c.heroic_inspiration)}
          disabled={!onToggleHeroicInspiration}
          aria-pressed={Boolean(c.heroic_inspiration)}
        >
          {c.heroic_inspiration ? '★ Yes' : '☆ No'}
        </button>
      </p>
      <p className="text-xs text-gray-200">
        Concentration:{' '}
        {c.concentration ? (
          <GlossaryTip name={String(c.concentration)} variant="inline" className="font-medium" />
        ) : (
          <span className="text-muted">None</span>
        )}
      </p>
      {lohMax > 0 && (
        <p className="text-xs text-gray-200">
          Lay on Hands: {Math.max(0, loh)}/{lohMax}
        </p>
      )}
      {effects.length > 0 && (
        <p className="text-xs text-gray-300">
          {effects
            .map((item) => {
              const name = String(item.name || '').trim();
              const dc = item.save_dc;
              return name && dc != null ? `${name} DC ${dc}` : name;
            })
            .filter(Boolean)
            .join(', ')}
        </p>
      )}
    </div>
  );
}

function DndGear({ character: c }: { character: Character }) {
  const items = (c.inventory || []).map((item) => String(item).trim()).filter(Boolean);
  return (
    <div className="rounded-md border border-border bg-bg/40 p-2 space-y-1">
      <div className="text-[10px] uppercase tracking-wide text-muted">Gear</div>
      <p className="text-xs text-gray-200">Coins: {formatCurrency(c.currency)}</p>
      <p className="text-xs text-gray-300 leading-snug">
        {items.length ? items.slice(0, 8).join(', ') : 'Inventory empty'}
        {items.length > 8 ? ` +${items.length - 8} more` : ''}
      </p>
    </div>
  );
}

function DndSpellSlots({ character: c, summary }: { character: Character; summary?: Record<string, unknown> }) {
  const slots = c.spell_slots || {};
  const spellSlotsMax = (summary?.spell_slots_max as Record<string, number> | undefined) || {};
  const wildShapeMax = Number(summary?.wild_shape_max ?? 0);
  if (Object.keys(slots).length === 0) return null;
  return (
    <div className="rounded-md border border-border bg-bg/40 p-2">
      <div className="text-[10px] uppercase tracking-wide text-muted mb-1.5">Spell slots</div>
      <div className="flex flex-wrap gap-1">
        {Object.entries(slots).map(([lvl, n]) => (
          <SpellSlotChip key={lvl} level={lvl} remaining={n} max={spellSlotsMax[lvl]} />
        ))}
      </div>
      {(wildShapeMax > 0 || (c.wild_shape_uses ?? 0) > 0) && (
        <p className="text-xs mt-1 text-muted">
          Wild Shape: {c.wild_shape_uses ?? 0}
          {wildShapeMax > 0 ? `/${wildShapeMax}` : ''}
        </p>
      )}
    </div>
  );
}

function SpellSlotChip({ level, remaining, max }: { level: string; remaining: number; max?: number }) {
  const label = max != null && max > 0 ? `L${level} ${remaining}/${max}` : `L${level} ${remaining}`;
  const empty = max != null && remaining === 0;
  return (
    <span
      className={`text-xs px-2 py-0.5 rounded border ${
        empty ? 'border-red-500/40 text-red-300/80' : 'border-border text-gray-200'
      }`}
    >
      {label}
    </span>
  );
}

const KEY_SKILLS = ['perception', 'stealth', 'survival', 'athletics', 'insight', 'medicine', 'arcana', 'nature'];
const SKILL_LABELS: Record<string, string> = {
  perception: 'Perception',
  stealth: 'Stealth',
  survival: 'Survival',
  athletics: 'Athletics',
  insight: 'Insight',
  medicine: 'Medicine',
  arcana: 'Arcana',
  nature: 'Nature',
};
const SKILL_ABILITIES: Record<string, string> = {
  perception: 'wis',
  stealth: 'dex',
  survival: 'wis',
  athletics: 'str',
  insight: 'wis',
  medicine: 'wis',
  arcana: 'int',
  nature: 'int',
};

const ABILITY_NAMES: Record<string, string> = {
  str: 'Strength',
  dex: 'Dexterity',
  con: 'Constitution',
  int: 'Intelligence',
  wis: 'Wisdom',
  cha: 'Charisma',
};

function DndAbilities({ character: c }: { character: Character }) {
  const scores = c.ability_scores || {};
  const pb = proficiencyBonus(c.level || 1);
  const saveProfs = new Set(c.save_proficiencies || []);
  return (
    <div className="rounded-md border border-border bg-bg/40 p-2">
      <div className="flex items-baseline justify-between text-[10px] uppercase tracking-wide text-muted mb-1.5">
        <span>Abilities</span>
        <span className="normal-case tracking-normal">score · mod · save</span>
      </div>
      <div className="grid grid-cols-2 min-[360px]:grid-cols-3 gap-1 text-xs">
        {(['str', 'dex', 'con', 'int', 'wis', 'cha'] as const).map((ab) => {
          const score = scores[ab] ?? 10;
          const mod = formatAbilityMod(score);
          const save = saveBonus(c, ab);
          const proficient = saveProfs.has(ab);
          return (
            <div
              key={ab}
              className="px-1.5 py-1 rounded bg-panel/50"
              title={`${ABILITY_NAMES[ab]} ${score}, modifier ${mod}, saving throw ${save}${proficient ? ' (proficient)' : ''}`}
            >
              <div className="flex justify-between gap-1">
                <span className="uppercase text-muted">{ab}</span>
                <span>
                  {score} <span className="font-semibold text-gray-100">{mod}</span>
                </span>
              </div>
              <div className={`text-[10px] text-right ${proficient ? 'text-accent' : 'text-muted'}`}>
                Save {save}
                {proficient ? ' ●' : ''}
              </div>
            </div>
          );
        })}
      </div>
      <p className="text-[10px] text-muted mt-1.5">Proficiency {formatMod(pb)} · ● proficient save</p>
    </div>
  );
}

function DndKeySkills({ character: c }: { character: Character }) {
  const profs = new Set(c.skill_proficiencies || []);
  const proficientSkills = KEY_SKILLS.filter((id) => profs.has(id));
  if (proficientSkills.length === 0) return null;
  return (
    <div className="rounded-md border border-border bg-bg/40 p-2">
      <div className="text-[10px] uppercase tracking-wide text-muted mb-1">Key skills</div>
      <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-xs">
        {proficientSkills.map((id) => (
          <GlossaryTip key={id} name={id} variant="custom">
            <span className="text-gray-300 cursor-pointer">
              {SKILL_LABELS[id]} {skillBonus(c, id, SKILL_ABILITIES[id])}
            </span>
          </GlossaryTip>
        ))}
      </div>
    </div>
  );
}

function DndSpellList({ character: c }: { character: Character }) {
  const prepared = c.prepared_spells?.length ? c.prepared_spells : c.known_spells || [];
  if (!c.cantrips?.length && !c.prepared_spells?.length && !c.spellbook?.length) return null;
  return (
    <details className="rounded-md border border-border bg-bg/40 p-2 group">
      <summary className="text-[10px] uppercase tracking-wide text-muted cursor-pointer hover:text-accent">
        Spells
      </summary>
      <div className="mt-2 space-y-2 text-xs text-gray-300">
        {c.cantrips?.length ? (
          <div>
            <span className="text-muted block mb-1">Cantrips</span>
            <GlossaryTagList items={c.cantrips} />
          </div>
        ) : null}
        {c.spellbook?.length ? (
          <div>
            <span className="text-muted block mb-1">Spellbook</span>
            <GlossaryTagList items={c.spellbook} />
          </div>
        ) : null}
        {prepared.length > 0 && (
          <div>
            <span className="text-muted block mb-1">Prepared</span>
            <GlossaryTagList items={prepared} />
          </div>
        )}
      </div>
    </details>
  );
}

function StatBar({ label, value, color, tipId }: { label: string; value: number; color: string; tipId?: string }) {
  const pct = statPercent(value);
  return (
    <div>
      <div className="flex justify-between items-center mb-1">
        {tipId ? (
          <HelpTip id={tipId} name={label}>
            <span className="text-xs text-muted capitalize cursor-help underline decoration-dotted decoration-muted/50">
              {label}
            </span>
          </HelpTip>
        ) : (
          <span className="text-xs text-muted capitalize">{label}</span>
        )}
        <span className="text-xs font-semibold tabular-nums">{value}</span>
      </div>
      <div className="h-2 rounded-full bg-bg overflow-hidden border border-border">
        <div className="h-full transition-[width]" style={{ width: `${pct}%`, backgroundColor: color }} />
      </div>
    </div>
  );
}

function BrambletrekPlaySidebar({
  character: c,
  summary,
  onMarkItemSpent,
}: {
  character: BrambletrekCharacter;
  summary?: Record<string, unknown>;
  onMarkItemSpent?: (card: string) => void;
}) {
  const legacyLabel = typeof summary?.legacy === 'string' && summary.legacy ? String(summary.legacy) : c.legacy || '';

  return (
    <div className="space-y-3 text-sm">
      <div>
        <h3 className="font-semibold text-accent leading-tight">
          {c.name || (
            <HelpTip id="gnawborn" name="Gnawborn">
              <span className="cursor-help underline decoration-dotted decoration-muted/50">Unnamed Gnawborn</span>
            </HelpTip>
          )}
        </h3>
        <p className="text-xs text-muted mt-0.5">{brambletrekSummaryLine(c, summary)}</p>
        {legacyLabel && <p className="text-xs text-muted/80">Legacy: {legacyLabel}</p>}
      </div>

      <div className="grid gap-2">
        {(['health', 'morale', 'supplies'] as const).map((k) => (
          <StatBar key={k} label={k} value={Number(c[k] ?? 10)} color={STAT_COLORS[k]} tipId={`bt-${k}`} />
        ))}
      </div>

      <div className="flex flex-wrap gap-1.5 text-xs">
        <span className="rounded-md border border-border bg-bg/60 px-2 py-1">Day {c.journey_day ?? 1}</span>
        {c.in_aldwund && (
          <span className="rounded-md border border-purple-500/30 bg-purple-500/10 px-2 py-1 text-purple-200">
            In Aldwund
          </span>
        )}
        {c.active_adventure && (
          <span className="rounded-md border border-border bg-bg/60 px-2 py-1 text-muted">{c.active_adventure}</span>
        )}
        {Number(c.extra_tactics_next_combat || 0) > 0 && (
          <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-amber-100">
            +{Number(c.extra_tactics_next_combat)} tactic next battle
          </span>
        )}
        {Number(c.next_combat_damage_bonus || 0) > 0 && (
          <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-amber-100">
            +{Number(c.next_combat_damage_bonus)} dmg next battle
          </span>
        )}
        {Number(c.next_combat_damage_reduction || 0) > 0 && (
          <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-amber-100">
            -{Number(c.next_combat_damage_reduction)} dmg taken next battle
          </span>
        )}
      </div>

      <BrambletrekKeptItems character={c} onMarkItemSpent={onMarkItemSpent} />
    </div>
  );
}

function BrambletrekKeptItems({
  character: c,
  onMarkItemSpent,
}: {
  character: BrambletrekCharacter;
  onMarkItemSpent?: (card: string) => void;
}) {
  const items = (Array.isArray(c.kept_items) ? c.kept_items : []).filter(
    (row) => row && String(row.card || '').trim(),
  );
  if (!items.length) return null;

  return (
    <div>
      <h4 className="text-[10px] uppercase tracking-wide text-muted">Kept items</h4>
      <ul className="mt-1 space-y-1.5">
        {items.map((row) => (
          <li
            key={row.card}
            className="rounded-md border border-border bg-bg/60 px-2 py-1.5 text-xs flex items-start justify-between gap-2"
          >
            <div className="min-w-0">
              <div className="text-gray-100">{displayLabel(row.label) || displayLabel(row.card)}</div>
              {row.note && <div className="text-muted mt-0.5">{row.note}</div>}
            </div>
            {onMarkItemSpent && (
              <button
                type="button"
                onClick={() => onMarkItemSpent(row.card)}
                className="shrink-0 rounded-md border border-border px-2 py-1 text-muted hover:text-gray-100 hover:border-accent/50"
              >
                Mark spent
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

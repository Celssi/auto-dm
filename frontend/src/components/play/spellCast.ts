import type { Character } from '../../types';

export interface SpellOption {
  name: string;
  kind: 'cantrip' | 'prepared' | 'known' | 'spellbook' | 'magic-initiate';
  cantrip: boolean;
  magicInitiate: boolean;
}

function norm(name: string) {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

export function listCastableSpells(character: Character): SpellOption[] {
  const seen = new Set<string>();
  const out: SpellOption[] = [];
  const add = (raw: string, kind: SpellOption['kind'], cantrip: boolean, magicInitiate: boolean) => {
    const name = String(raw || '').trim();
    const key = norm(name);
    if (!name || !key || seen.has(key)) return;
    seen.add(key);
    out.push({ name, kind, cantrip, magicInitiate });
  };
  const fc = character.feature_choices || {};
  const miCantrips = fc.magic_initiate_cantrips;
  if (Array.isArray(miCantrips)) {
    for (const name of miCantrips) add(String(name), 'magic-initiate', true, true);
  }
  const miSpell = String(fc.magic_initiate_level1 || '').trim();
  if (miSpell) add(miSpell, 'magic-initiate', false, true);
  for (const name of character.cantrips || []) add(name, 'cantrip', true, false);
  for (const name of character.prepared_spells || []) add(name, 'prepared', false, false);
  for (const name of character.known_spells || []) add(name, 'known', false, false);
  for (const name of character.spellbook || []) add(name, 'spellbook', false, false);
  return out;
}

function originHasMagicInitiate(character: Character): boolean {
  const feat = [character.origin_feat, character.versatile_origin_feat, ...(character.feats || [])]
    .join(' ')
    .toLowerCase();
  if (feat.includes('magic initiate') || feat.includes('magic_initiate')) return true;
  const fc = character.feature_choices || {};
  return Boolean(String(fc.magic_initiate_level1 || '').trim());
}

export function canCastMagicInitiateFree(character: Character, spellName: string): boolean {
  if (!spellName) return false;
  if (Boolean(character.feature_choices?._magic_initiate_free_used)) return false;
  if (!originHasMagicInitiate(character)) return false;
  const miSpell = String(character.feature_choices?.magic_initiate_level1 || '').trim();
  if (!miSpell) return false;
  return norm(spellName) === norm(miSpell);
}

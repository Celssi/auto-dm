import type { Character } from '../../../../types';
import { spellPickLabel } from '../../dnd5eCharacterCreation';
import { Field } from '../../../../components/ui/forms/Field';
import MultiChoice from '../../../../components/ui/forms/MultiChoice';
import type { WizardClassOption } from './wizardConstants';
import CreationChoicesForm from '../CreationChoicesForm';
import { choicesForDraft, type CreationChoiceCatalog } from '../../../../lib/creationChoices';

interface Props {
  char: Character;
  patch: (p: Partial<Character>) => void;
  selectedClass?: WizardClassOption;
  classSkillOptions: { id: string; label: string }[];
  spellLimits: { cantrips: number; known: number; prepared: number; spellbook?: number };
  spellField: 'known_spells' | 'prepared_spells';
  spellList: Record<string, string[]>;
  spellOptions: string[];
  options?: Record<string, unknown>;
}

const EMPTY_OPTIONS: Record<string, unknown> = {};

function keepPreparedInBook(prepared: string[], book: string[]) {
  const allowed = new Set(book);
  return prepared.filter((name) => allowed.has(name));
}

function preparedSpellMax(spellLimits: Props['spellLimits'], spellField: Props['spellField']) {
  return spellLimits[spellField === 'known_spells' ? 'known' : 'prepared'];
}

function preparedSpellOptions(isWizard: boolean, spellbook: string[] | undefined, spellOptions: string[]) {
  if (isWizard && (spellbook || []).length) return spellbook || [];
  return spellOptions;
}

function WizardSpellcastingFields({
  char,
  patch,
  selectedClass,
  spellLimits,
  spellField,
  spellList,
  spellOptions,
}: {
  char: Character;
  patch: (p: Partial<Character>) => void;
  selectedClass: WizardClassOption;
  spellLimits: Props['spellLimits'];
  spellField: Props['spellField'];
  spellList: Record<string, string[]>;
  spellOptions: string[];
}) {
  const isWizard = selectedClass.id === 'wizard';
  const spellbookMax = Number(spellLimits.spellbook || 0);
  const preparedMax = preparedSpellMax(spellLimits, spellField);
  const preparedOptions = preparedSpellOptions(isWizard, char.spellbook, spellOptions);
  const showSpellbook = isWizard && spellbookMax > 0;
  return (
    <>
      {spellLimits.cantrips > 0 && (
        <Field label={`Cantrips (max ${spellLimits.cantrips})`}>
          <MultiChoice
            value={char.cantrips}
            onChange={(cantrips) => patch({ cantrips })}
            options={spellList.cantrips || []}
            max={spellLimits.cantrips}
          />
        </Field>
      )}
      {showSpellbook && (
        <Field
          label={`Spellbook (pick ${spellbookMax} level 1 wizard spells)`}
          hint="You copy these into your book. Prepare a subset below. Ritual Adept uses the book, not prepared spells."
        >
          <MultiChoice
            value={char.spellbook || []}
            onChange={(picks) => {
              const nextBook = picks.slice(0, spellbookMax);
              const prepared = keepPreparedInBook((char.prepared_spells || []) as string[], nextBook);
              patch({ spellbook: nextBook, prepared_spells: prepared });
            }}
            options={spellOptions}
            max={spellbookMax}
            searchable
          />
        </Field>
      )}
      {preparedMax > 0 && (
        <Field
          label={`${spellPickLabel(selectedClass.spellcasting)} (max ${preparedMax})`}
          hint={isWizard ? 'Choose from your spellbook.' : undefined}
        >
          <MultiChoice
            value={(char[spellField] as string[]) || []}
            onChange={(picks) => patch({ [spellField]: picks })}
            options={preparedOptions}
            max={preparedMax}
            searchable={preparedOptions.length > 12}
          />
        </Field>
      )}
    </>
  );
}

export default function WizardSkillsSpellsStep({
  char,
  patch,
  selectedClass,
  classSkillOptions,
  spellLimits,
  spellField,
  spellList,
  spellOptions,
  options = EMPTY_OPTIONS,
}: Props) {
  const catalog = (options.creation_choice_catalog || {}) as CreationChoiceCatalog;
  const magicInitiateChoices = choicesForDraft(char, options, catalog).filter((choice) =>
    String(choice.id || '').startsWith('magic_initiate'),
  );
  const skillPicks = selectedClass?.skill_choices || 0;
  const showSkills = Boolean(selectedClass) && skillPicks > 0;

  return (
    <div className="space-y-5">
      {showSkills && selectedClass && (
        <Field label={`Class skills (pick ${selectedClass.skill_choices})`}>
          <MultiChoice
            value={(char.class_skill_choices || []) as string[]}
            onChange={(next) => patch({ class_skill_choices: next })}
            options={classSkillOptions.map((sk) => sk.id)}
            max={selectedClass.skill_choices}
            searchable={classSkillOptions.length > 12}
          />
        </Field>
      )}
      {selectedClass?.spellcasting && (
        <WizardSpellcastingFields
          char={char}
          patch={patch}
          selectedClass={selectedClass}
          spellLimits={spellLimits}
          spellField={spellField}
          spellList={spellList}
          spellOptions={spellOptions}
        />
      )}
      {magicInitiateChoices.length > 0 && (
        <div className="space-y-3 rounded-lg border border-border p-4">
          <p className="text-sm text-muted leading-relaxed">
            Sage and other Magic Initiate backgrounds pick two cantrips and one 1st-level spell here. You can cast the
            1st-level spell once per Long Rest without a slot.
          </p>
          <CreationChoicesForm char={char} options={options} patch={patch} choices={magicInitiateChoices} />
        </div>
      )}
    </div>
  );
}

import { Select } from './Select';

export type TranslationMode = 'natural' | 'flow' | 'fast' | 'full' | 'threeStep';

/** The flags a translation request carries for each mode. */
export interface TranslationModeOptions {
  fast?: boolean;
  natural?: boolean;
  /** Flow: Natural, with the pauses placed only once each sentence is finished. */
  pausesAfter?: boolean;
  /** 3-Step Script: the team's own three prompts (translate, review, proof and shorten). */
  threeStep?: boolean;
}

export const translationModeOptions = (mode: TranslationMode): TranslationModeOptions => ({
  fast: mode === 'fast',
  natural: mode === 'natural' || mode === 'flow',
  ...(mode === 'flow' && { pausesAfter: true }),
  ...(mode === 'threeStep' && { threeStep: true }),
});

const translationModes: { value: TranslationMode; label: string; description: string }[] = [
  { value: 'natural', label: 'Natural', description: 'Translates whole sentences into spoken language and checks their meaning.' },
  { value: 'flow', label: 'Flow', description: 'Writes each sentence whole first, then finds where the speaker\'s pauses fit in it. The wording never bends to a pause.' },
  { value: 'fast', label: 'Fast', description: 'Writes whole sentences using the transcript context and your style in a single pass.' },
  { value: 'full', label: 'Full', description: 'Uses the most thorough checks for meaning, terms and how each line fits its cue.' },
  { value: 'threeStep', label: '3-Step Script', description: 'Your team\'s three prompts in order: translate, review, then proof and shorten, then placed on the lines.' },
];

interface TranslationModeSelectProps {
  id: string;
  value: TranslationMode;
  onChange: (mode: TranslationMode) => void;
  disabled?: boolean;
  className?: string;
}

export function TranslationModeSelect({ id, value, onChange, disabled, className }: TranslationModeSelectProps) {
  return (
    <Select
      id={id}
      value={value}
      options={translationModes}
      onChange={(value) => {
        const option = translationModes.find((mode) => mode.value === value);
        if (option) onChange(option.value);
      }}
      disabled={disabled}
      className={className}
    />
  );
}

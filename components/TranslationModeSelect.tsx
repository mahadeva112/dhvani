import { Select } from './Select';

export type TranslationMode = 'natural' | 'fast' | 'full';

const translationModes: { value: TranslationMode; label: string; description: string }[] = [
  { value: 'natural', label: 'Natural', description: 'Translates whole sentences into spoken language and checks their meaning.' },
  { value: 'fast', label: 'Fast', description: 'Writes whole sentences using the transcript context and your style in a single pass.' },
  { value: 'full', label: 'Full', description: 'Uses the most thorough checks for meaning, terms and how each line fits its cue.' },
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

import React, { useEffect, useMemo, useState } from 'react';
import { Select, type SelectOption } from './Select';
import { CAPTION_FONTS } from '../services/captionStyle';
import { canListSystemFonts, loadSystemFonts, loadSystemFontsIfAllowed, onSystemFonts, systemFontsNow } from '../services/systemFonts';

/*
 * A font list: the app's own fonts first, then every font installed on this
 * computer (read the first time the list is opened). Type to find one.
 */
export const FontSelect: React.FC<{
  value: string;
  onChange: (font: string) => void;
  ariaLabel: string;
  size?: 'sm' | 'md';
  className?: string;
}> = ({ value, onChange, ariaLabel, size = 'sm', className }) => {
  const [system, setSystem] = useState<string[]>(() => systemFontsNow() ?? []);
  useEffect(() => {
    const off = onSystemFonts(setSystem);
    void loadSystemFontsIfAllowed();
    return off;
  }, []);
  const options = useMemo<SelectOption[]>(() => {
    const own: string[] = [...CAPTION_FONTS];
    const seen = new Set(own.map((f) => f.toLowerCase()));
    const rest = system.filter((f) => !seen.has(f.toLowerCase()));
    // A font this project uses that this computer lacks still shows, so the list names it.
    const missing = value && !seen.has(value.toLowerCase()) && !rest.some((f) => f.toLowerCase() === value.toLowerCase()) ? [value] : [];
    return [
      ...own.map((f) => ({ value: f, label: f })),
      ...missing.map((f) => ({ value: f, label: f, hint: systemFontsNow() ? 'not on this computer' : undefined })),
      ...rest.map((f) => ({ value: f, label: f })),
    ];
  }, [system, value]);
  // Reading the fonts may ask for permission, which a browser only allows on a click or key press.
  const load = () => {
    if (!systemFontsNow() && canListSystemFonts()) void loadSystemFonts();
  };
  return (
    <span className="contents" onPointerDownCapture={load} onKeyDownCapture={load}>
      <Select value={value} onChange={onChange} ariaLabel={ariaLabel} size={size} className={className} options={options} searchable rememberAs="font" />
    </span>
  );
};

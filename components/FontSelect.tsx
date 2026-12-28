import React, { useEffect, useMemo, useState } from 'react';
import { BUNDLED_FONTS } from '../services/bundledFonts';
import { Select, type SelectOption } from './Select';
import { CAPTION_FONTS } from '../services/captionStyle';
import { canListSystemFonts, loadSystemFonts, loadSystemFontsIfAllowed, onSystemFonts, systemFontsNow } from '../services/systemFonts';
import { SCRIPT_FONTS, fontDrawsScript, fontInstalled, textScript } from '../services/fontScript';

/*
 * A font list: the app's own fonts first, then every font installed on this
 * computer (read the first time the list is opened). Type to find one.
 * With a `sample` in an Indian script, the fonts that draw its letters come
 * first; the rest are listed after, marked, since the picture shows those
 * letters in the system's own font whatever is picked.
 */
export const FontSelect: React.FC<{
  value: string;
  onChange: (font: string) => void;
  ariaLabel: string;
  size?: 'sm' | 'md';
  className?: string;
  /** The text the font is for (a caption): its script decides which fonts come first. */
  sample?: string;
}> = ({ value, onChange, ariaLabel, size = 'sm', className, sample }) => {
  const [system, setSystem] = useState<string[]>(() => systemFontsNow() ?? []);
  useEffect(() => {
    const off = onSystemFonts(setSystem);
    void loadSystemFontsIfAllowed();
    return off;
  }, []);
  const script = useMemo(() => textScript(sample), [sample]);
  const options = useMemo<SelectOption[]>(() => {
    // The script's own system fonts this computer has, then the app's usual ones.
    const scriptFonts = script ? (SCRIPT_FONTS[script.name] ?? []).filter(fontInstalled) : [];
    const own: string[] = [...new Set([...scriptFonts, ...CAPTION_FONTS])];
    const seen = new Set(own.map((f) => f.toLowerCase()));
    // The fonts that come with Dhvani are there on every computer, whatever its own list says.
    const rest = [...new Map([...BUNDLED_FONTS.map((f) => f.family), ...system].map((f) => [f.toLowerCase(), f])).values()].filter((f) => !seen.has(f.toLowerCase())).sort((a, b) => a.localeCompare(b));
    // A font this project uses that this computer lacks still shows, so the list names it.
    const missing = value && !seen.has(value.toLowerCase()) && !rest.some((f) => f.toLowerCase() === value.toLowerCase()) ? [value] : [];
    const listed: SelectOption[] = [
      ...own.map((f) => ({ value: f, label: f })),
      ...missing.map((f) => ({ value: f, label: f, hint: systemFontsNow() ? 'not on this computer' : undefined })),
      ...rest.map((f) => ({ value: f, label: f })),
    ];
    if (!script) return listed;
    const draws = `Draws ${script.name}`;
    // One that comes with Dhvani may not be loaded yet, and then measures as if it had none of them.
    const comesWith = new Set((SCRIPT_FONTS[script.name] ?? []).filter((f) => BUNDLED_FONTS.some((b) => b.family === f)));
    const not = `No ${script.name} letters: shows the system font`;
    const marked = listed.map((o) => ((comesWith.has(o.value) || fontDrawsScript(o.value, script)) ? { ...o, group: draws } : { ...o, group: not, hint: o.hint ?? `no ${script.name}` }));
    return [...marked.filter((o) => o.group === draws), ...marked.filter((o) => o.group !== draws)];
  }, [system, value, script]);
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

/** Under a font list: why the picked font changes nothing on an Indian-script caption. Null when it draws the letters. */
export const FontScriptNote: React.FC<{ font: string; sample?: string }> = ({ font, sample }) => {
  const script = useMemo(() => textScript(sample), [sample]);
  if (!script || fontDrawsScript(font, script)) return null;
  const installed = fontInstalled(font);
  return (
    <p className="text-[11px] leading-snug text-amber-200/80">
      {installed ? `${font} has no ${script.name} letters, so they show in the system font. Pick one from the top of the list.` : `${font} is not on this computer. Pick one from the top of the list.`}
    </p>
  );
};

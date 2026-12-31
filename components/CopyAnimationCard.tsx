import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Languages, Loader2, X } from 'lucide-react';
import { Segmented } from './InspectorCard';
import { Select } from './Select';
import { PhoneticTextarea } from './review/PhoneticTextarea';
import { DEFAULT_LANGUAGES } from './ProHeader';
import type { ScreenText } from './ScreenTextPanel';
import { bestMatch, copiedText, copyLanes, exactMatch, matchMotion, type MotionMatch } from '../services/motionCopy';
import { boxOf, clockText, textInFor, type FindCopy, type ScreenFind } from '../services/screenText';
import { translateScreenTexts } from '../services/screenTextScan';
import { drawTextItem, graphemes, textMotion, type TextItem } from '../services/textOverlay';

/*
 * Copy animation (Mock A): in the Screen page's Inspector, the picked text —
 * on this video or on a reference video from the Media bin — is watched as
 * it comes in and every animation Video edit can draw is matched to it. The
 * user picks one, gives the words in each language (their own, or Automatic,
 * which translates only when they choose it), and each language goes on a
 * lane of its own. The video's own words stay unless they hide them.
 */

const newId = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));
/** A language's own name (বাংলা for Bengali), else the name given. */
export const languageName = (code: string) => DEFAULT_LANGUAGES.find((l) => l.code === code)?.label.match(/\(([^)]+)\)/)?.[1] ?? code;

/** The reference playing (looped round its coming in) beside the copy drawn on its clean frame, in step. */
const SideBySide: React.FC<{ url: string; find: ScreenFind; clean: string | null; item: TextItem | null; aspect: number }> = ({ url, find, clean, item, aspect }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const itemRef = useRef(item);
  itemRef.current = item;
  const from = Math.max(0, find.start - 0.4);
  const to = Math.min(find.end, find.start + 3.2);
  useEffect(() => {
    if (!clean) {
      imgRef.current = null;
      return;
    }
    const img = new Image();
    img.onload = () => (imgRef.current = img);
    img.src = clean;
  }, [clean]);
  useEffect(() => {
    const v = videoRef.current;
    if (v) v.currentTime = from;
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas) return;
      if (video.currentTime >= to || video.currentTime < from - 0.05) video.currentTime = from;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      if (imgRef.current) ctx.drawImage(imgRef.current, 0, 0, w, h);
      else {
        ctx.fillStyle = '#111';
        ctx.fillRect(0, 0, w, h);
      }
      const it = itemRef.current;
      if (it && video.currentTime >= it.start) {
        try {
          drawTextItem(ctx, it, w, h, textMotion(it, video.currentTime));
        } catch {
          /* a font still loading: drawn on the next frame */
        }
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [from, to]);
  const wide = 320;
  return (
    <div className="grid grid-cols-2 gap-1.5">
      <figure className="m-0 rounded-md overflow-hidden border border-edge bg-black">
        <video ref={videoRef} src={url} muted autoPlay playsInline loop className="block w-full" style={{ aspectRatio: String(aspect) }} />
        <figcaption className="h-5 px-1.5 flex items-center text-[10px] text-slate-400 bg-[#18191c]">Reference</figcaption>
      </figure>
      <figure className="m-0 rounded-md overflow-hidden border border-edge bg-black">
        <canvas ref={canvasRef} width={wide} height={Math.round(wide / aspect)} className="block w-full" style={{ aspectRatio: String(aspect) }} />
        <figcaption className="h-5 px-1.5 flex items-center text-[10px] text-slate-400 bg-[#18191c] truncate">{item ? `Yours · ${languageName(item.copy?.lane ?? '')}` : 'Yours'}</figcaption>
      </figure>
    </div>
  );
};

export const CopyAnimationCard: React.FC<{
  screen: ScreenText;
  find: ScreenFind;
  /** The reference video's name when the find is on one (not this video). */
  reference: string | null;
  dubLanguage: string;
  playhead: number;
  length: number;
  texts: TextItem[];
  onTextsChange: (texts: TextItem[]) => void;
  onEditText?: (id: string) => void;
}> = ({ screen, find, reference, dubLanguage, playhead, length, texts, onTextsChange, onEditText }) => {
  const [clean, setClean] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [translating, setTranslating] = useState<string | null>(null);
  const [when, setWhen] = useState<'same' | 'playhead'>(reference ? 'playhead' : 'same');
  const [hide, setHide] = useState(false);
  const [adding, setAdding] = useState(false);
  const watching = screen.tracing === find.id;
  const findRef = useRef(find);
  findRef.current = find;

  // Watched once: kept with the find. The clean frame is grabbed each time the card opens.
  useEffect(() => {
    setNote(null);
    setClean(null);
    setWhen(reference ? 'playhead' : 'same');
    let gone = false;
    if (!find.trace) void screen.traceFind(find).then((c) => !gone && setClean(c));
    else void screen.frameAt(Math.max(0, find.start - 0.2)).then((c) => !gone && setClean(c));
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [find.id, screen.videoUrl]);

  const matches = useMemo<MotionMatch[]>(() => {
    // The animations most alike, and the reference's own motion as keyframes (any motion at all, copied as it moved).
    if (find.trace) {
      const exact = exactMatch(find.trace);
      return [...matchMotion(find.trace, 4), ...(exact ? [exact] : [])].sort((a, b) => b.score - a.score);
    }
    // Not watched (yet, or it could not be): what the measuring found, as Video edit's own In motion.
    const kind = find.look?.in;
    if (!kind || kind.kind === 'cut') return [];
    const id = textInFor(kind);
    return [{ key: `in:${id}`, kind: 'in', id, name: `As found (${kind.kind})`, family: 'Measured', score: 0, seconds: kind.seconds }];
  }, [find.trace, find.look]);

  const copy: FindCopy = find.copy ?? { langs: [{ lang: dubLanguage, text: reference ? '' : find.replace.trim() }] };
  const picked = matches.find((m) => m.key === copy.picked) ?? matches[0] ?? null;
  const save = (next: Partial<FindCopy>) => screen.patchFind(find.id, { copy: { ...copy, ...next } });
  const setLang = (lang: string, patch: Partial<FindCopy['langs'][number]>) => save({ langs: copy.langs.map((l) => (l.lang === lang ? { ...l, ...patch } : l)) });
  const used = new Set(copy.langs.map((l) => l.lang));

  const automatic = async (lang: string) => {
    setTranslating(lang);
    setNote(null);
    try {
      const [out] = await translateScreenTexts([findRef.current.text], lang);
      const now = findRef.current.copy ?? copy;
      screen.patchFind(find.id, { copy: { ...now, langs: now.langs.map((l) => (l.lang === lang ? { ...l, text: out ?? '', auto: true } : l)) } });
      if (!out) setNote({ ok: false, text: `No ${lang} words came back. Type them, or try again.` });
    } catch (err) {
      setNote({ ok: false, text: `Could not translate: ${errorText(err)}` });
    } finally {
      setTranslating(null);
    }
  };

  const look = find.look ?? { box: boxOf(find), textColor: '#ffffff', bandColor: '#000000', in: { kind: 'cut' as const, seconds: 0.1 }, out: { kind: 'fade' as const, seconds: 0.3 } };
  const span = Math.max(0.5, find.end - find.start);
  const startAt = when === 'same' ? find.start : Math.max(0, Math.min(playhead, Math.max(0, length - 0.2)));
  const refLetters = Math.max(1, graphemes(find.text.replace(/\s+/g, '')).length);
  const refLines = Math.max(1, find.text.split('\n').length);
  /** The copy in `lang`'s words, as it would go on its lane (the one already there for this text and language is updated). */
  const build = (lang: string, text: string, auto: boolean, at: number): TextItem | null => {
    if (!picked || !text.trim()) return null;
    const was = texts.find((t) => t.copy?.find === find.id && t.copy.lane === lang && (t.copy.ref ?? '') === (reference ?? ''));
    return copiedText({
      id: was?.id ?? newId(),
      text,
      lane: lang,
      match: picked,
      look,
      from: find.text,
      refLetters,
      refLines,
      start: at,
      end: Math.min(length || at + span, at + span),
      find: find.id,
      ...(reference ? { ref: reference } : {}),
      auto,
      hide: !reference && hide,
      ...(find.trace ? { trace: find.trace } : {}),
    });
  };
  const ready = copy.langs.filter((l) => l.text.trim());
  const first = ready[0];
  const preview = first ? build(first.lang, first.text, Boolean(first.auto), find.start) : picked ? build(dubLanguage, languageName(dubLanguage), false, find.start) : null;

  const put = () => {
    if (!picked || !ready.length) return;
    setAdding(true);
    const made = ready.map((l) => build(l.lang, l.text, Boolean(l.auto), startAt)).filter((t): t is TextItem => Boolean(t));
    const byId = new Map(made.map((t) => [t.id, t]));
    const kept = texts.map((t) => byId.get(t.id) ?? t);
    const added = made.filter((t) => !texts.some((x) => x.id === t.id));
    const all = [...kept, ...added].sort((a, b) => a.start - b.start);
    onTextsChange(all);
    save({ picked: picked.key });
    const lanes = copyLanes(all);
    setNote({ ok: true, text: `On ${made.map((t) => `${lanes.find((l) => l.lane === t.copy?.lane)?.label ?? 'T3'} · ${languageName(t.copy?.lane ?? '')}`).join(', ')}.` });
    setAdding(false);
  };
  const placed = texts.filter((t) => t.copy?.find === find.id && (t.copy.ref ?? '') === (reference ?? ''));

  /**
   * Every text found on the video at once, each with its own measured
   * motion (the exact one, as keyframes; else the animation most like it),
   * in `lang`: their own words, or Automatic ones when asked for. Each is
   * watched first if it is not yet. One change: one Undo takes them all back.
   */
  const [allBusy, setAllBusy] = useState<string | null>(null);
  const copyAll = async (auto: boolean) => {
    const lang = copy.langs[0]?.lang ?? dubLanguage;
    const finds = screen.state.finds.filter((f) => !f.skipped && f.text.trim());
    if (!finds.length) return;
    setAllBusy('Reading…');
    setNote(null);
    try {
      const words = auto ? await translateScreenTexts(finds.map((f) => f.text), lang) : finds.map((f) => f.text);
      const made: TextItem[] = [];
      for (const [n, f0] of finds.entries()) {
        setAllBusy(`Watching ${n + 1} of ${finds.length}…`);
        if (!f0.trace) await screen.traceFind(f0);
        const f = screen.latestFind(f0.id) ?? f0;
        const exact = f.trace ? exactMatch(f.trace) : null;
        const best = f.trace ? bestMatch([...matchMotion(f.trace, 1), ...(exact ? [exact] : [])]) : null;
        const fLook = f.look ?? { box: boxOf(f), textColor: '#ffffff', bandColor: '#000000', in: { kind: 'cut' as const, seconds: 0.1 }, out: { kind: 'fade' as const, seconds: 0.3 } };
        const text = (words[n] ?? '').trim();
        if (!best || !text) continue;
        const was = texts.find((t) => t.copy?.find === f.id && t.copy.lane === lang && (t.copy.ref ?? '') === (reference ?? ''));
        const at = when === 'same' ? f.start : Math.max(0, playhead + (f.start - finds[0].start));
        made.push(
          copiedText({
            id: was?.id ?? newId(),
            text,
            lane: lang,
            match: best,
            look: fLook,
            from: f.text,
            refLetters: Math.max(1, graphemes(f.text.replace(/\s+/g, '')).length),
            refLines: Math.max(1, f.text.split('\n').length),
            start: at,
            end: Math.min(length || at + (f.end - f.start), at + Math.max(0.5, f.end - f.start)),
            find: f.id,
            ...(reference ? { ref: reference } : {}),
            auto,
            hide: !reference && hide,
            ...(f.trace ? { trace: f.trace } : {}),
          })
        );
      }
      const byId = new Map(made.map((t) => [t.id, t]));
      onTextsChange([...texts.map((t) => byId.get(t.id) ?? t), ...made.filter((t) => !texts.some((x) => x.id === t.id))].sort((a, b) => a.start - b.start));
      setNote({ ok: true, text: `${made.length} of ${finds.length} texts copied in ${languageName(lang)}${auto ? ' (Automatic words: check them)' : ''}.` });
    } catch (err) {
      setNote({ ok: false, text: `Could not copy them all: ${errorText(err)}` });
    } finally {
      setAllBusy(null);
    }
  };

  return (
    <div className="rounded-xl border border-edge flex flex-col text-[12px] overflow-hidden">
      <div className="h-8 px-3 flex items-center gap-2 bg-[#18191c] border-b border-edge">
        <Copy className="w-3.5 h-3.5 text-indigo-300" />
        <span className="font-semibold">Copy animation</span>
        <span className="flex-1" />
        <span className="text-[11px] text-slate-500 font-mono tabular-nums">{clockText(find.start)}–{clockText(find.end)}</span>
      </div>
      <div className="p-3 flex flex-col gap-3">
        <SideBySide url={screen.videoUrl} find={find} clean={clean} item={preview} aspect={screen.aspect} />

        {screen.state.finds.filter((f) => !f.skipped).length > 1 && (
          <div className="flex items-center gap-2 text-[11px]">
            <span className="text-slate-400 truncate">Every text found ({screen.state.finds.filter((f) => !f.skipped).length}), each with its own motion:</span>
            <span className="flex-1" />
            {allBusy ? (
              <span className="flex items-center gap-1 text-slate-300 whitespace-nowrap">
                <Loader2 className="w-3 h-3 animate-spin" /> {allBusy}
              </span>
            ) : (
              <>
                <button type="button" onClick={() => void copyAll(false)} title="Their own words, to type over afterwards" className="h-6 px-2 rounded-md border border-edge text-slate-200 hover:bg-white/5 whitespace-nowrap cursor-default">
                  Copy all
                </button>
                <button type="button" onClick={() => void copyAll(true)} title={`Copy all, the words in ${languageName(copy.langs[0]?.lang ?? dubLanguage)} (Automatic)`} className="h-6 px-2 rounded-md border border-indigo-400/60 text-indigo-100 hover:bg-indigo-500/15 whitespace-nowrap cursor-default">
                  Copy all · Automatic {languageName(copy.langs[0]?.lang ?? dubLanguage)}
                </button>
              </>
            )}
          </div>
        )}

        <section className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            <span className="uppercase tracking-[0.06em] font-semibold">Match</span>
            <span className="flex-1" />
            {watching ? (
              <span className="flex items-center gap-1">
                <Loader2 className="w-3 h-3 animate-spin" /> Watching it come in…
              </span>
            ) : find.trace ? (
              <span>{Math.round(find.trace.frames.length * find.trace.step * 10) / 10} s watched · 30 fps</span>
            ) : (
              <button type="button" onClick={() => void screen.traceFind(find).then(setClean)} className="h-5 px-1.5 rounded text-slate-300 hover:text-white hover:bg-white/5 cursor-default">
                Watch again
              </button>
            )}
          </div>
          {/* The room of the five it finds, kept while it watches: the words under it stay */}
          <div className={watching ? 'min-h-[156px]' : undefined}>
          {matches.length ? (
            <div role="listbox" aria-label="Animations that move like it" className="flex flex-col gap-1">
              {matches.map((m) => {
                const on = picked?.key === m.key;
                return (
                  <button
                    key={m.key}
                    type="button"
                    role="option"
                    aria-selected={on}
                    onClick={() => save({ picked: m.key })}
                    title={m.kind === 'exact' ? `The reference's own motion, frame by frame, as keyframes (${m.seconds?.toFixed(2)} s): any motion, copied as it moved` : m.kind === 'preset' ? `${m.name} (${m.family})${m.speed && m.speed !== 1 ? ` at ${m.speed}× speed` : ''}${m.stepMs !== undefined ? `, ${m.stepMs} ms between letters` : ''}` : `${m.name}, ${m.seconds} s`}
                    className={`h-7 px-2 rounded-md border flex items-center gap-2 text-left cursor-default ${on ? 'border-indigo-400/70 bg-indigo-500/15 text-white' : 'border-edge text-slate-300 hover:bg-white/[0.04]'}`}
                  >
                    <span className="truncate">{m.name}</span>
                    <span className="text-[10px] text-slate-500 truncate">{m.family}</span>
                    <span className="flex-1" />
                    {m.score > 0 && (
                      <>
                        <span className="w-10 h-1 rounded-full bg-slate-700 overflow-hidden shrink-0">
                          <span className="block h-full bg-emerald-400" style={{ width: `${m.score}%` }} />
                        </span>
                        <span className="w-8 text-right font-mono tabular-nums text-[11px]">{m.score}%</span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            !watching && <p className="text-[11px] text-slate-500">It shows at once (no animation was seen). A cut is copied as a cut.</p>
          )}
          </div>
          {picked && picked.score > 0 && picked.score < 60 && <p className="text-[11px] text-amber-300">Close, not the same: none of Video edit's animations moves quite like it.</p>}
          {find.look && (
            <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
              Look copied: <span className="inline-block w-3 h-3 rounded-sm border border-white/20" style={{ background: find.look.textColor }} /> its colour, place and size
            </p>
          )}
        </section>

        <section className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            <span className="uppercase tracking-[0.06em] font-semibold">Words</span>
            <span className="flex-1" />
            <span className="text-slate-500 truncate">From: {find.text.replace(/\n/g, ' / ')}</span>
          </div>
          {copy.langs.map((l) => (
            <div key={l.lang} className="flex flex-col gap-1 rounded-lg border border-edge p-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-slate-200 w-20 truncate" title={l.lang}>
                  {languageName(l.lang)}
                </span>
                <Segmented<'mine' | 'auto'>
                  value={l.auto ? 'auto' : 'mine'}
                  options={[
                    ['mine', 'My words'],
                    ['auto', 'Automatic'],
                  ]}
                  onChange={(v) => {
                    if (v === 'auto') void automatic(l.lang);
                    else setLang(l.lang, { auto: false });
                  }}
                  label={`Where the ${l.lang} words come from`}
                />
                <span className="flex-1" />
                {copy.langs.length > 1 && (
                  <button type="button" onClick={() => save({ langs: copy.langs.filter((x) => x.lang !== l.lang) })} aria-label={`Remove ${l.lang}`} title={`Remove ${l.lang}`} className="h-5 w-5 rounded grid place-items-center text-slate-500 hover:text-white hover:bg-white/10 cursor-default">
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
              <PhoneticTextarea
                value={l.text}
                language={l.lang}
                onChange={(text) => setLang(l.lang, { text, auto: false })}
                rows={Math.min(3, Math.max(1, l.text.split('\n').length))}
                placeholder={translating === l.lang ? 'Translating…' : `${languageName(l.lang)} words`}
                className={`w-full resize-none rounded-md bg-[#0c0d0f] border px-2 py-1.5 text-[12px] text-white outline-none focus:border-indigo-400 ${l.auto ? 'border-amber-400/40' : 'border-edge'}`}
              />
              <div className="flex items-center gap-2 text-[10px] text-slate-500 min-h-4">
                {translating === l.lang ? (
                  <span className="flex items-center gap-1">
                    <Loader2 className="w-3 h-3 animate-spin" /> Translating…
                  </span>
                ) : l.auto ? (
                  <>
                    <span className="px-1 rounded bg-amber-400/15 text-amber-300 font-semibold">Automatic</span>
                    <span>Typing in it makes it your words.</span>
                    <span className="flex-1" />
                    <button type="button" onClick={() => void automatic(l.lang)} className="h-5 px-1.5 rounded text-slate-300 hover:text-white hover:bg-white/5 cursor-default">
                      ↻ Again
                    </button>
                  </>
                ) : (
                  !l.text.trim() && <span className="text-amber-300">Empty · type, or pick Automatic</span>
                )}
              </div>
            </div>
          ))}
          <div className="flex items-center gap-1 flex-wrap">
            {DEFAULT_LANGUAGES.filter((l) => !used.has(l.code)).length > 0 && (
              <Select
                value=""
                onChange={(lang) => lang && save({ langs: [...copy.langs, { lang, text: '' }] })}
                size="sm"
                ariaLabel="Add a language"
                placeholder="+ Language"
                options={DEFAULT_LANGUAGES.filter((l) => !used.has(l.code)).map((l) => ({ value: l.code, label: l.label }))}
              />
            )}
            {copy.langs.some((l) => !l.text.trim()) && (
              <button
                type="button"
                disabled={Boolean(translating)}
                onClick={() => void Promise.all(copy.langs.filter((l) => !l.text.trim()).map((l) => automatic(l.lang)))}
                title="Translate only the languages still empty (your own words are never touched)"
                className="h-6 px-2 rounded-md border border-edge text-[11px] text-slate-300 hover:text-white hover:bg-white/5 disabled:opacity-40 flex items-center gap-1 cursor-default"
              >
                <Languages className="w-3 h-3" /> Empty ones Automatic
              </button>
            )}
          </div>
        </section>

        <section className="flex flex-col gap-1.5">
          <div className="text-[11px] text-slate-400 uppercase tracking-[0.06em] font-semibold">Where</div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>When</span>
            {reference ? (
              <Segmented<'same' | 'playhead'>
                value={when}
                options={[
                  ['playhead', `At playhead ${clockText(playhead)}`],
                  ['same', `At ${clockText(find.start)}`],
                ]}
                onChange={setWhen}
                label="When the copy starts"
              />
            ) : (
              <span className="text-slate-300">With the old text · {clockText(find.start)}</span>
            )}
          </div>
          {!reference && (
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
              <span>Old words</span>
              <Segmented<'keep' | 'hide'>
                value={hide ? 'hide' : 'keep'}
                options={[
                  ['keep', 'Keep'],
                  ['hide', 'Hide (band)'],
                ]}
                onChange={(v) => setHide(v === 'hide')}
                label="Whether the video's own words are hidden"
              />
            </div>
          )}
          <p className="text-[11px] text-slate-500">Each language on its own new track. Its colour, place and size follow the reference; change them later on the Text page.</p>
          <button
            type="button"
            disabled={!picked || !ready.length || adding}
            onClick={put}
            className="h-8 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:hover:bg-indigo-600 text-[12px] font-semibold text-white flex items-center justify-center gap-1.5 cursor-default"
          >
            {placed.length ? 'Update on the tracks' : 'Put on new tracks'}
            {ready.length > 0 && ` · ${ready.length} language${ready.length === 1 ? '' : 's'}`}
          </button>
          {note && <p className={`text-[11px] ${note.ok ? 'text-emerald-300' : 'text-rose-300'}`}>{note.text}</p>}
          {placed.length > 0 && onEditText && (
            <div className="flex items-center gap-1 flex-wrap text-[11px] text-slate-500">
              Placed:
              {placed.map((t) => (
                <button key={t.id} type="button" onClick={() => onEditText(t.id)} className="h-5 px-1.5 rounded bg-white/[0.05] text-slate-200 hover:bg-white/10 cursor-default" title="Edit it on the Text page">
                  {languageName(t.copy?.lane ?? '')}
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

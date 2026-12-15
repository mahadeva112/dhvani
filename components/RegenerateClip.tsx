import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AlertCircle, Check, ChevronRight, Copy, Film, Languages, LoaderCircle, RotateCw, Undo2 } from 'lucide-react';
import { explainGenerationError } from '../services/generationErrors';
import type { GenerationProfile } from '../services/mediaGeneration';
import { isSubtitle, type RegenGroup, type RegenHow, type RegenShot, type RegenTextBy } from '../services/regenerate';
import type { StretchSource } from '../services/regenerateRead';
import { formatTimecode } from './TimelineControls';
import { ToolWindow, toolPrimaryButton, toolSecondaryButton, toolTextButton } from './ToolWindow';

/*
 * Regenerate in the dub language, the two faces of it (Mock A + B):
 * RegenForm, the small form on the clip (or on V1's box) that reads the
 * clip and shows what will be made; RegenPage, the window that goes shot
 * by shot, the old one beside the new one.
 */

/** Where one shot stands. */
export interface ShotStatus {
  state: 'waiting' | 'running' | 'failed' | 'done' | 'kept';
  progress?: string;
  error?: string;
}

const seconds = (n: number) => `${n.toFixed(1)} s`;

/** Words and subtitles found, counted for a summary line. */
export const wordCounts = (group: RegenGroup) => {
  const all = group.shots.flatMap((shot) => shot.texts);
  const subtitles = all.filter(isSubtitle).length;
  return { words: all.length - subtitles, subtitles };
};

/** The words of a group's shots, each with what it becomes; edits go to the shot. Subtitles are marked and left out. */
const WordsList: React.FC<{ group: RegenGroup; onShot: (n: number, patch: Partial<RegenShot>) => void; disabled?: boolean }> = ({ group, onShot, disabled }) => {
  const rows = group.shots.flatMap((shot, n) => shot.texts.map((t, k) => ({ n, k, t, shot })));
  if (!rows.length) return <p className="text-[11px] text-slate-500">No words are written in the picture.</p>;
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)_12px_minmax(0,1fr)] gap-x-1.5 gap-y-1 items-center max-h-36 overflow-y-auto pr-1 [scrollbar-width:thin]">
      {rows.map(({ n, k, t, shot }) => {
        const subtitle = isSubtitle(t);
        const flip = () => onShot(n, { texts: shot.texts.map((x, j) => (j === k ? { ...x, kind: subtitle ? 'text' : 'subtitle' } : x)) });
        return (
        <React.Fragment key={`${n}-${k}`}>
          <button
            type="button"
            disabled={disabled}
            onClick={flip}
            title={
              subtitle
                ? "A subtitle burned into the video: left out of the new version, the dub's own captions take its place. Click if it is part of the picture"
                : 'Part of the picture: made again in the language. Click if it is a subtitle'
            }
            className={`h-[18px] px-1.5 rounded text-[10px] font-semibold whitespace-nowrap disabled:opacity-60 ${subtitle ? 'bg-amber-500/15 text-amber-300 hover:bg-amber-500/25' : 'bg-slate-700/60 text-slate-300 hover:bg-slate-700'}`}
          >
            {subtitle ? 'Subtitle' : 'In picture'}
          </button>
          <span className={`truncate text-[11px] ${subtitle ? 'text-slate-500' : 'text-slate-400'}`} title={t.text}>{t.text.replace(/\n/g, ' ')}</span>
          <span aria-hidden="true" className="text-slate-600 text-[11px]">→</span>
          {subtitle ? (
            <span className="truncate text-[11px] italic text-slate-500" title="The dub's own captions show the words; the new shot has no subtitle">Left out · dub captions</span>
          ) : (
          <input
            value={t.replace}
            disabled={disabled}
            aria-label={`“${t.text.replace(/\n/g, ' ')}” in ${group.language}`}
            onChange={(e) => onShot(n, { texts: shot.texts.map((x, j) => (j === k ? { ...x, replace: e.target.value } : x)) })}
            className="min-w-0 h-6 rounded-md border border-slate-700 bg-[#0e1015] px-1.5 text-[11.5px] text-slate-100 focus:outline-none focus:border-indigo-400 disabled:opacity-60"
          />
          )}
        </React.Fragment>
        );
      })}
    </div>
  );
};

/** Plain words for a reading that failed (the text model, not the media gateway). */
const ReadFailed: React.FC<{ error: string; onRetry: () => void }> = ({ error, onRetry }) => (
  <div role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/[.07] px-2.5 py-2 text-[11.5px]">
    <p className="flex items-start gap-1.5 font-semibold text-rose-200">
      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden="true" />
      Reading the clip didn't work
    </p>
    <p className="mt-1 pl-5 leading-snug text-slate-300 break-words">{error}</p>
    <button type="button" onClick={onRetry} className="mt-1.5 ml-5 text-[11px] text-indigo-300 hover:text-indigo-200">Read again</button>
  </div>
);

/* ---------- Mock A: the small form on the clip ---------- */

export const RegenForm: React.FC<{
  group: RegenGroup;
  /** The box on the timeline the form sits over. */
  boxId: string;
  /** What reading is doing now; '' when it is not reading. */
  step: string;
  videoModel: string | null;
  /** '' when the video gateway is set, else what to set. */
  gap: string | null;
  onChange: (patch: Partial<RegenGroup>) => void;
  onShot: (n: number, patch: Partial<RegenShot>) => void;
  onRead: () => void;
  onMake: () => void;
  onOpenPage: () => void;
  onRemove: () => void;
  onClose: () => void;
}> = ({ group, boxId, step, videoModel, gap, onChange, onShot, onRead, onMake, onOpenPage, onRemove, onClose }) => {
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const toMake = group.shots.filter((s) => !s.keep && !s.clipId).length;
  const { words, subtitles } = wordCounts(group);
  const ready = group.state === 'read' && !step && toMake > 0 && gap === '';

  // Over its box while the timeline scrolls and zooms, as the Generate form is.
  useLayoutEffect(() => {
    let frame = 0;
    const follow = () => {
      const anchor = document.querySelector(`[data-gen-box="${CSS.escape(boxId)}"]`)?.getBoundingClientRect();
      const height = panel.current?.offsetHeight ?? 300;
      const width = panel.current?.offsetWidth ?? 420;
      if (anchor) {
        const above = anchor.top - height - 8;
        const top = above >= 8 ? above : Math.min(window.innerHeight - height - 8, anchor.bottom + 8);
        const left = Math.max(8, Math.min(window.innerWidth - width - 8, anchor.left + Math.min(anchor.width, 120) / 2 - 40));
        setPlace((was) => (was && Math.abs(was.left - left) < 0.5 && Math.abs(was.top - top) < 0.5 ? was : { left, top }));
      }
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [boxId]);

  useEffect(() => {
    const away = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (panel.current?.contains(target) || target?.closest?.(`[data-gen-box="${CSS.escape(boxId)}"]`)) return;
      onClose();
    };
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  }, [boxId, onClose]);

  return (
    <div
      ref={panel}
      role="dialog"
      aria-label={`Regenerate in ${group.language}`}
      className="fixed z-[90] w-[420px] rounded-xl border border-slate-700 bg-[#15171d] shadow-2xl shadow-black/60 text-[12px] text-slate-200"
      style={place ? { left: place.left, top: place.top } : { left: 0, top: 0, visibility: 'hidden' }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        } else if (e.key === 'Enter' && !e.shiftKey && (e.target as HTMLElement).tagName !== 'TEXTAREA' && ready) {
          e.preventDefault();
          onMake();
        }
      }}
    >
      <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-800 text-slate-400">
        <span className="font-semibold text-slate-100 whitespace-nowrap">Regenerate in {group.language}</span>
        <span className="font-mono text-[11px] tabular-nums truncate">
          {group.source === 'v1' ? 'V1' : group.name} · {formatTimecode(group.start)} → {formatTimecode(group.end)}
        </span>
        <span className="ml-auto font-mono text-[11px] tabular-nums whitespace-nowrap">
          {seconds(group.end - group.start)}
          {group.shots.length ? ` · ${group.shots.length} shot${group.shots.length === 1 ? '' : 's'}` : ''}
        </span>
      </div>
      <div className="grid gap-2.5 px-3 py-2.5">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-0.5 rounded-md bg-black/20 px-2 py-1.5 text-[11px]">
          <dt className="text-slate-400">Video model</dt>
          <dd className={`truncate font-mono ${videoModel ? 'text-indigo-200' : 'text-amber-300/80'}`}>{videoModel === null ? '…' : videoModel || 'not set'}</dd>
          <dt className="text-slate-400">Text</dt>
          <dd className="truncate text-slate-300">
            {group.state === 'draft'
              ? '…'
              : `${words} ${words === 1 ? 'word' : 'words'} in the picture → ${group.textBy === 'dhvani' ? 'drawn by DHVANI' : 'drawn by the model'}${subtitles ? ` · ${subtitles} subtitle${subtitles === 1 ? '' : 's'} left out` : ''}`}
          </dd>
        </dl>
        {step ? (
          <p role="status" className="flex items-center gap-2 text-[11.5px] text-slate-300">
            <LoaderCircle className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            {step}…
          </p>
        ) : group.error && group.state === 'draft' ? (
          <ReadFailed error={group.error} onRetry={onRead} />
        ) : group.state === 'draft' ? (
          <button type="button" onClick={onRead} className="justify-self-start h-7 px-3 rounded-md border border-slate-700 text-slate-200 hover:bg-slate-800">
            Read the clip
          </button>
        ) : (
          <WordsList group={group} onShot={onShot} />
        )}
        <textarea
          value={group.note}
          rows={2}
          maxLength={500}
          placeholder="Anything to change in the new version (the people's dress, the signs, the colours)"
          onChange={(e) => onChange({ note: e.target.value })}
          className="w-full resize-none rounded-lg border border-slate-700 bg-[#0e1015] px-2.5 py-1.5 text-[12px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-400"
        />
        <p className="text-[11px] leading-snug text-slate-400">
          Each shot is made again from its first frame. The old {group.source === 'v1' ? 'video' : 'clip'} stays; the new shots go on V{group.track} over it.
        </p>
        {gap && <p className="text-[11px] text-amber-300">{gap}</p>}
      </div>
      <div className="flex items-center gap-2 px-3 py-2 border-t border-slate-800">
        <button type="button" onClick={onRemove} className="h-7 px-2 rounded-md text-[11.5px] text-slate-400 hover:text-rose-300 hover:bg-slate-800">
          Cancel
        </button>
        <button
          type="button"
          onClick={onOpenPage}
          disabled={group.state === 'draft'}
          className="h-7 px-2 inline-flex items-center gap-1 rounded-md text-[11.5px] text-slate-300 hover:bg-slate-800 disabled:opacity-40"
          title="Go shot by shot: change what each one shows, keep some as they are"
        >
          Shots <ChevronRight className="w-3 h-3" aria-hidden="true" />
        </button>
        <span className="ml-auto text-[11px] text-slate-500">Esc closes</span>
        <button
          type="button"
          onClick={onMake}
          disabled={!ready}
          className="h-7 px-3 inline-flex items-center gap-1.5 rounded-md bg-indigo-600 text-white font-semibold hover:bg-indigo-500 disabled:opacity-50 disabled:hover:bg-indigo-600"
        >
          Regenerate{toMake > 1 ? ` ${toMake} shots` : ''}
          <kbd className="font-mono text-[10px] opacity-75">Enter</kbd>
        </button>
      </div>
    </div>
  );
};

/* ---------- Mock B: shot by shot ---------- */

const STATUS_TEXT: Record<ShotStatus['state'], string> = { waiting: 'Not made yet', running: 'Making', failed: 'Failed', done: 'Done', kept: 'Kept: original' };
const STATUS_TONE: Record<ShotStatus['state'], string> = {
  waiting: 'text-slate-500',
  running: 'text-indigo-300',
  failed: 'text-rose-300',
  done: 'text-emerald-300',
  kept: 'text-slate-400',
};

/** A video of a stretch of a file, held on its first frame until played. */
const ShotVideo = React.forwardRef<HTMLVideoElement, { url: string | null; from: number; label: string; tone: string }>(({ url, from, label, tone }, ref) => (
  <div className="relative aspect-video rounded-lg overflow-hidden border border-slate-800 bg-black">
    {url ? (
      <video
        ref={ref}
        src={`${url}#t=${from.toFixed(3)}`}
        muted
        playsInline
        preload="auto"
        className="w-full h-full object-contain"
      />
    ) : (
      <div className="w-full h-full grid place-items-center text-[11px] text-slate-600">Not made yet</div>
    )}
    <span className={`absolute left-1.5 bottom-1.5 rounded bg-black/70 px-1.5 text-[10px] font-semibold ${tone}`}>{label}</span>
  </div>
));

export const RegenPage: React.FC<{
  group: RegenGroup;
  step: string;
  videoModel: string | null;
  gap: string | null;
  status: (n: number) => ShotStatus;
  /** Where the old video of the group is. */
  source: StretchSource | null;
  /** The file of a clip made for a shot. */
  clipFile: (id: string) => File | undefined;
  onChange: (patch: Partial<RegenGroup>) => void;
  onShot: (n: number, patch: Partial<RegenShot>) => void;
  onRead: () => void;
  onMake: () => void;
  onRedo: (n: number) => void;
  onUseOriginal: (n: number) => void;
  onClose: () => void;
}> = ({ group, step, videoModel, gap, status, source, clipFile, onChange, onShot, onRead, onMake, onRedo, onUseOriginal, onClose }) => {
  const [picked, setPicked] = useState(0);
  const shot = group.shots[picked] as RegenShot | undefined;
  const made = shot?.clipId ? clipFile(shot.clipId) : undefined;
  const [madeUrl, setMadeUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!made) {
      setMadeUrl(null);
      return;
    }
    const url = URL.createObjectURL(made);
    setMadeUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [made]);
  const before = useRef<HTMLVideoElement>(null);
  const after = useRef<HTMLVideoElement>(null);
  const toMake = group.shots.filter((s, n) => !s.keep && !s.clipId && status(n).state !== 'running').length;
  const playBoth = () => {
    if (!shot) return;
    const pairs: [HTMLVideoElement | null, number][] = [
      [before.current, source ? source.fileTime(shot.start) : 0],
      [after.current, 0],
    ];
    for (const [v, at] of pairs) {
      if (!v) continue;
      v.currentTime = at;
      void v.play().catch(() => undefined);
      window.setTimeout(() => v.pause(), (shot.end - shot.start) * 1000);
    }
  };

  const radio = <T extends string>(value: T, on: T, set: (v: T) => void, title: string, hint: string, disabled = false) => (
    <label key={value} className={`grid grid-cols-[14px_minmax(0,1fr)] gap-2 items-start rounded-lg border px-2.5 py-2 ${disabled ? 'opacity-50 border-slate-800' : on === value ? 'border-indigo-500/70 bg-indigo-500/10' : 'border-slate-800 hover:border-slate-700'}`}>
      <input type="radio" className="mt-0.5 accent-indigo-500" checked={on === value} disabled={disabled} onChange={() => set(value)} />
      <span className="min-w-0">
        <span className="block text-[12px] text-slate-200">{title}</span>
        <span className="block text-[10.5px] leading-snug text-slate-500">{hint}</span>
      </span>
    </label>
  );

  return (
    <ToolWindow
      onClose={onClose}
      title={`Regenerate in ${group.language}`}
      subtitle={`${group.source === 'v1' ? 'V1' : group.name} · ${formatTimecode(group.start)} → ${formatTimecode(group.end)} · ${group.shots.length} shot${group.shots.length === 1 ? '' : 's'}`}
      icon={Languages}
      tone="indigo"
      widthClassName="max-w-[64rem]"
      heightClassName="h-[min(46rem,92vh)]"
      layerClassName="z-[95]"
      bodyScrolls={false}
      footer={
        <>
          <button type="button" className={toolTextButton} onClick={onRead} disabled={Boolean(step) || group.state === 'made'} title="Read the clip again: new shots and words">
            <RotateCw className="w-3.5 h-3.5" /> Read again
          </button>
          <span className="ml-auto text-[11.5px] text-slate-500">{toMake ? `Uses gateway credits for ${toMake} shot${toMake === 1 ? '' : 's'}` : ''}</span>
          <button type="button" className={toolSecondaryButton} onClick={onClose}>Close</button>
          <button type="button" className={toolPrimaryButton} onClick={onMake} disabled={!toMake || Boolean(step) || gap !== ''}>
            {toMake ? `Regenerate ${toMake} shot${toMake === 1 ? '' : 's'}` : 'Nothing left to make'}
          </button>
        </>
      }
    >
      <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)_17rem]">
        <div className="min-h-0 overflow-y-auto p-4 grid content-start gap-3 border-r border-edge [scrollbar-width:thin]">
          {step && (
            <p role="status" className="flex items-center gap-2 text-[12px] text-slate-300">
              <LoaderCircle className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> {step}…
            </p>
          )}
          {group.error && group.state === 'draft' && !step && <ReadFailed error={group.error} onRetry={onRead} />}
          {shot && (
            <div className="grid gap-2">
              <div className="grid grid-cols-2 gap-2">
                <ShotVideo ref={before} url={source?.url ?? null} from={source ? source.fileTime(shot.start) : 0} label={`Original · shot ${picked + 1}`} tone="text-slate-300" />
                <ShotVideo ref={after} url={madeUrl} from={0} label={`${group.language} · shot ${picked + 1}`} tone="text-indigo-300" />
              </div>
              <button type="button" onClick={playBoth} className="justify-self-start h-7 px-3 inline-flex items-center gap-1.5 rounded-md border border-slate-700 text-[11.5px] text-slate-200 hover:bg-slate-800">
                <Film className="w-3.5 h-3.5" aria-hidden="true" /> Play shot {picked + 1} side by side
              </button>
            </div>
          )}
          <ol className="grid gap-1.5" aria-label="Shots">
            {group.shots.map((s, n) => {
              const st = status(n);
              return (
                <li
                  key={n}
                  onClick={() => setPicked(n)}
                  className={`grid grid-cols-[72px_minmax(0,1fr)_auto] gap-2.5 items-start rounded-lg border p-2 cursor-default ${picked === n ? 'border-indigo-500/60 bg-indigo-500/[.06]' : 'border-slate-800 hover:border-slate-700'}`}
                >
                  {s.thumb ? <img src={s.thumb} alt="" className="w-[72px] aspect-video object-cover rounded" /> : <div className="w-[72px] aspect-video rounded bg-slate-800" />}
                  <div className="min-w-0 grid gap-1">
                    <span className="font-mono text-[10.5px] text-slate-500">
                      Shot {n + 1} · {formatTimecode(s.start)} – {formatTimecode(s.end)} · {seconds(s.end - s.start)}
                    </span>
                    <textarea
                      value={s.description}
                      rows={2}
                      maxLength={1000}
                      aria-label={`What shot ${n + 1} shows`}
                      onChange={(e) => onShot(n, { description: e.target.value })}
                      className="w-full resize-y rounded-md border border-slate-800 bg-[#0e1015] px-2 py-1 text-[11.5px] leading-snug text-slate-200 focus:outline-none focus:border-indigo-400"
                    />
                    {s.texts.length > 0 && (
                      <span className="text-[10.5px] text-slate-500 truncate">
                        Words: {s.texts.map((t) => (isSubtitle(t) ? `${t.text.replace(/\n/g, ' ')} (subtitle, left out)` : `${t.text.replace(/\n/g, ' ')} → ${t.replace.replace(/\n/g, ' ')}`)).join(' · ')}
                      </span>
                    )}
                    {st.state === 'failed' && st.error && <ProblemNote raw={st.error} kind="video" model={videoModel ?? undefined} />}
                  </div>
                  <div className="grid justify-items-end gap-1">
                    <span className={`text-[11px] whitespace-nowrap ${STATUS_TONE[st.state]}`}>{st.state === 'running' && st.progress ? st.progress : STATUS_TEXT[st.state]}</span>
                    {group.state === 'made' && st.state !== 'running' && !s.keep && (
                      <button type="button" onClick={(e) => (e.stopPropagation(), onRedo(n))} className="inline-flex items-center gap-1 text-[11px] text-indigo-300 hover:text-indigo-200" title={s.clipId ? 'Make this shot again: a new take, the old ones kept' : 'Make this shot'}>
                        <RotateCw className="w-3 h-3" /> {s.clipId ? 'Again' : 'Make'}
                      </button>
                    )}
                    {st.state !== 'running' && (s.clipId || !s.keep) && (
                      <button
                        type="button"
                        onClick={(e) => (e.stopPropagation(), s.clipId ? onUseOriginal(n) : onShot(n, { keep: true }))}
                        className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200"
                        title="Leave this shot as it is in the original"
                      >
                        <Undo2 className="w-3 h-3" /> Use the original
                      </button>
                    )}
                    {s.keep && !s.clipId && (
                      <button type="button" onClick={(e) => (e.stopPropagation(), onShot(n, { keep: false }))} className="text-[11px] text-slate-400 hover:text-slate-200">
                        Make it new
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
        <div className="min-h-0 overflow-y-auto p-4 grid content-start gap-3 [scrollbar-width:thin]">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-0.5 rounded-md bg-black/20 px-2 py-1.5 text-[11px]">
            <dt className="text-slate-400">Video model</dt>
            <dd className={`truncate font-mono ${videoModel ? 'text-indigo-200' : 'text-amber-300/80'}`}>{videoModel === null ? '…' : videoModel || 'not set'}</dd>
          </dl>
          {gap && <p className="text-[11px] text-amber-300">{gap}</p>}
          <div className="grid gap-1.5">
            <span className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-500">How to make it</span>
            {radio<RegenHow | 'motion'>('motion', group.how, () => undefined, 'Keep the motion', 'Needs a video model that takes a video. The gateway’s video model takes a start picture, so this is off.', true)}
            {radio<RegenHow>('frame', group.how, (how) => onChange({ how }), 'From the first frame', 'Each shot starts from its own first frame and moves as described. Closest to the original.')}
            {radio<RegenHow>('prompt', group.how, (how) => onChange({ how }), 'From the description only', 'A new picture from the words alone: the look can change.')}
          </div>
          <div className="grid gap-1.5">
            <span className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-500">Words in the picture</span>
            <p className="text-[10.5px] leading-snug text-slate-500">Subtitles burned into the video are found apart and left out: the dub's own captions show the words.</p>
            {radio<RegenTextBy>('dhvani', group.textBy, (textBy) => onChange({ textBy }), `DHVANI writes them in ${group.language}`, 'Clean letters over the old ones, as texts you can move and restyle.', group.state === 'made')}
            {radio<RegenTextBy>('model', group.textBy, (textBy) => onChange({ textBy }), 'The model draws them', 'Often comes out with wrong letters in Indian scripts.', group.state === 'made')}
          </div>
          <label className="grid gap-1 text-[11px] text-slate-400">
            For every shot
            <textarea
              value={group.note}
              rows={3}
              maxLength={500}
              placeholder="Same colours and style, people in Indian dress"
              onChange={(e) => onChange({ note: e.target.value })}
              className="w-full resize-y rounded-md border border-slate-700 bg-[#0e1015] px-2 py-1.5 text-[12px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-400"
            />
          </label>
          {group.state !== 'draft' && (
            <div className="grid gap-1.5">
              <span className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-500">Words, in {group.language}</span>
              <WordsList group={group} onShot={onShot} disabled={group.state === 'made'} />
            </div>
          )}
        </div>
      </div>
    </ToolWindow>
  );
};

/** A failed generation, explained: what went wrong, what to do, and the gateway's own words under Details. */
export const ProblemNote: React.FC<{ raw: string; kind: GenerationProfile; model?: string }> = ({ raw, kind, model }) => {
  const problem = explainGenerationError(raw, kind, model);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <div role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/[.07] px-2.5 py-2 text-[11.5px]">
      <p className="flex items-start gap-1.5 font-semibold text-rose-200">
        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-px" aria-hidden="true" />
        <span className="min-w-0">{problem.title}</span>
      </p>
      <p className="mt-1 pl-5 leading-snug text-slate-300">{problem.fix}</p>
      {model && <p className="mt-1 pl-5 text-[10.5px] text-slate-500">{kind === 'image' ? 'Image' : 'Video'} model: <span className="font-mono text-slate-400">{model}</span></p>}
      {problem.details !== problem.fix && (
        <div className="mt-1.5 pl-5">
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="inline-flex items-center gap-1 text-[10.5px] text-slate-400 hover:text-slate-200">
            <ChevronRight className={`w-3 h-3 transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden="true" />
            Details
          </button>
          {open && (
            <div className="mt-1 relative">
              <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-words rounded-md bg-black/40 p-2 pr-7 font-mono text-[10px] leading-snug text-slate-400 [scrollbar-width:thin]">
                {problem.details}
              </pre>
              <button
                type="button"
                aria-label="Copy the details"
                title="Copy the details"
                onClick={() => {
                  void navigator.clipboard?.writeText(problem.details).then(() => {
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1500);
                  });
                }}
                className="absolute top-1 right-1 grid place-items-center w-5 h-5 rounded text-slate-500 hover:text-slate-200 hover:bg-white/10"
              >
                {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

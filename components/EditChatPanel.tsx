import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowUp, Check, ClipboardList, Frame, Image as ImageIcon, ImagePlus, Loader2, Plus, Sparkles, Square, SquareDashedMousePointer, Type, X } from 'lucide-react';
import { standsAt, withComp } from '../services/chatAnimation';
import { beforeOf, CHAT_ZOOMS, clipOf, movePicture, type ChatDraft, type ChatPlace, type ChatZoom, type PictureDraft, type TextDraft } from '../services/editChat';
import { chatFor, rowOf, type ChatDesk, type ChatFormats, type ChatMessage, type ChatRow, type EditChat, type FrameShot } from '../services/editChatStore';
import { takeOffFormat } from '../services/formats';
import { findAnyFormat, formatsNow, loadFormats, putOnVideo, withReady } from '../services/formatStore';
import { getGenerationModels, modelsFor, type GenerationModels } from '../services/mediaGeneration';
import { fitToPicture } from '../services/sayIt';
import type { TextItem } from '../services/textOverlay';
import type { BatchJob } from '../types';
import { isImageFile, videoInsertEnd, type VideoInsert } from '../services/videoEdit';
import { ColorPicker } from './ColorPicker';
import { CompControlsCard } from './CompControlsCard';
import { InspectorCard } from './InspectorCard';
import { Select } from './Select';

/*
 * Chat (Video edit's rail, Mock A, 2026-12-25, docs/chat-box-mock.html): say
 * what should be on the video, see it there as a draft, change it by saying
 * more or in the Inspector beside it, then Keep. Pictures are changed here
 * too, with a place marked on them if need be. A saved format goes on by its
 * name, or by the kind of video it is for (services/formats.ts). An animation
 * is drawn by the AI, looked over by it, and then changed like any other
 * (services/chatAnimation.ts).
 */

const MODEL_KEY = 'dhvani.chat.pictureModel';

/** The project's chat, and what the editor draws of it. */
export const useEditChat = ({
  projectId,
  place,
  pickedId,
  takeFrame,
  whole,
  timeline,
  onKeep,
  onSeek,
}: {
  projectId: string;
  place: ChatPlace;
  pickedId: string | null;
  takeFrame: ((t: number) => Promise<FrameShot>) | null;
  /** The project and how to change all of it, for a format; null in a nested timeline. */
  whole: { project: BatchJob; apply: (change: (job: BatchJob) => { updates: Partial<BatchJob>; render?: boolean }, label: string) => void } | null;
  /** How long the timeline is, for a format. */
  timeline: number;
  /** The drafts into the project, as one step; and what to pick after. `format`: the one on the video is kept with them. */
  onKeep: (clips: VideoInsert[], texts: TextItem[], last: ChatDraft | null, format: boolean) => void;
  onSeek: (t: number) => void;
}) => {
  const chat = useMemo(() => chatFor(projectId), [projectId]);
  const state = useSyncExternalStore(chat.subscribe, chat.get);
  const [model, setModelNow] = useState(() => {
    try {
      return localStorage.getItem(MODEL_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const setModel = (next: string) => {
    setModelNow(next);
    try {
      localStorage.setItem(MODEL_KEY, next);
    } catch {
      // Kept for this window only.
    }
  };
  const now = useRef({ whole, length: timeline, aspect: place.aspect });
  now.current = { whole, length: timeline, aspect: place.aspect };
  const put = whole?.project.videoFormat;
  const formatOn = put && !put.kept ? { id: put.id, name: put.name, noTitle: !put.textId && Boolean(findAnyFormat(formatsNow(), put.id)?.parts.title) } : null;
  const formats: ChatFormats | null = whole && {
    where: `${whole.project.id}/${whole.project.videoTimelines?.current ?? ''}`,
    all: () => withReady(formatsNow()),
    on: formatOn,
    use: (format, words, signal) => {
      const { project } = now.current.whole ?? whole;
      // Put on again, or another in its place: the title keeps the words it has.
      const text = project.videoFormat?.kept ? undefined : project.videoTexts?.find((t) => t.id === project.videoFormat?.textId);
      return putOnVideo(project, format, words.title || !text ? words : { title: text.text, sub: text.sub }, () => now.current, (change, label) => now.current.whole?.apply(change, label), signal);
    },
    off: () => now.current.whole?.apply((job) => takeOffFormat(job), `Format off: ${formatOn?.name ?? ''}`),
  };
  const formatRow = chat.formatRow(formatOn);
  const desk = useRef<ChatDesk>({ place, pickedId, takeFrame, model, formats });
  desk.current = { place, pickedId, takeFrame, model, formats };
  const startOf = (d: ChatDraft) => (d.kind === 'text' ? [d.item.start, d.item.end] : [d.clip.start, videoInsertEnd(d.clip, place.length)]);
  /** A draft picked: the Inspector shows it, and the playhead goes to it. */
  const pick = (id: string) => {
    const d = chat.draft(id);
    if (!d) return;
    chat.set({ picked: id });
    const [from, to] = startOf(d);
    if (desk.current.place.playhead < from || desk.current.place.playhead >= to) onSeek(from);
  };
  return {
    chat,
    state,
    model,
    setModel,
    length: place.length,
    place: () => desk.current.place,
    canFrame: Boolean(takeFrame),
    /** The line at the playhead, or the moment: what "here" means. */
    here: place.lines.find((l) => place.playhead >= l.start && place.playhead < l.end) ?? null,
    playhead: place.playhead,
    picked: chat.draft(state.picked),
    pick,
    send: async (words: string) => {
      const from = desk.current.place.playhead;
      const ok = await chat.send(words, () => desk.current);
      // An animation begins empty: the playhead goes to where it stands, unless it was moved meanwhile.
      const last = chat.get().messages.at(-1);
      const d = chat.draft(chat.get().picked);
      const made = d?.kind === 'text' && d.item.comp && last?.who === 'app' && last.rows.some((r) => r.draft === d.id);
      if (made && Math.abs(desk.current.place.playhead - from) < 0.05) onSeek(standsAt(d.item));
      return ok;
    },
    frame: async () => {
      if (state.frame) return chat.set({ frame: null });
      try {
        const shot = await desk.current.takeFrame?.(desk.current.place.playhead);
        if (shot) chat.set({ frame: shot, note: '' });
      } catch (err) {
        chat.set({ note: err instanceof Error ? err.message : String(err) });
      }
    },
    /** The reply whose format is on the video, not kept yet. */
    formatRow,
    /** A format kept on the Format page instead. */
    formatKept: put?.kept ? put.id : null,
    formatOff: () => formats && chat.formatOff(formats),
    keep: () => {
      if ((!chat.get().drafts.length && !formatRow) || chat.get().busy) return;
      const { clips, texts, last } = chat.kept(desk.current.place);
      onKeep(clips, texts, last, Boolean(formatRow));
      chat.done(formatRow);
    },
    undoAll: () => {
      chat.undoAll();
      if (formatRow) formats?.off();
    },
    fresh: () => (formatRow ? chat.set({ note: 'Keep or undo the changes first.' }) : chat.fresh()),
  };
};
export type EditChatHost = ReturnType<typeof useEditChat>;

/** A file's address while it is shown. */
export const useFileUrl = (file: File | null | undefined) => {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) return setUrl(null);
    const made = URL.createObjectURL(file);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [file]);
  return url;
};
const Thumb: React.FC<{ file: File; className: string }> = ({ file, className }) => {
  const url = useFileUrl(file);
  return url ? <img src={url} alt="" draggable={false} className={`${className} object-cover`} /> : <span className={`${className} bg-slate-800`} />;
};

const secs = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const chip = 'h-[22px] max-w-full inline-flex items-center gap-1 rounded-md border px-1.5 text-[11px] whitespace-nowrap';
const tool = 'h-7 px-2 rounded-md inline-flex items-center gap-1.5 text-[11px] text-slate-300 hover:text-white hover:bg-white/[0.07] aria-pressed:bg-indigo-500/25 aria-pressed:text-indigo-100 disabled:opacity-40 disabled:hover:bg-transparent cursor-default whitespace-nowrap';

/** A picture's versions, in a row: the one that shows is lit. */
const Versions: React.FC<{ d: PictureDraft; chat: EditChat; size?: string }> = ({ d, chat, size = 'w-[52px] h-[34px]' }) => (
  <div role="group" aria-label="Versions" className="flex flex-wrap gap-1">
    {d.versions.map((v, n) => {
      const from = d.versions.findIndex((x) => x.id === v.from);
      return (
        <button
          key={v.id}
          type="button"
          aria-pressed={n === d.at}
          aria-label={`Version ${n + 1}`}
          title={`${n + 1}. ${v.name || 'Picture'}${from >= 0 ? ` (made from ${from + 1})` : ''}`}
          onClick={() => {
            chat.put({ ...d, at: n });
            chat.set({ picked: d.id });
          }}
          className={`relative ${size} rounded-[5px] overflow-hidden border-2 cursor-default ${n === d.at ? 'border-indigo-400' : 'border-transparent hover:border-slate-500'}`}
        >
          <Thumb file={v.file} className="absolute inset-0 w-full h-full" />
          <span className="absolute left-0.5 bottom-0.5 min-w-[14px] h-[14px] px-0.5 rounded-[3px] bg-black/70 text-[10px] leading-[14px] text-white tabular-nums text-center">{n + 1}</span>
        </button>
      );
    })}
  </div>
);

const Row: React.FC<{ row: ChatRow; host: EditChatHost; live: boolean }> = ({ row, host, live }) => {
  const d = host.chat.draft(row.draft);
  // As it is now, while it is a draft; as this reply left it, once kept or taken back.
  const there = live && d;
  const now = there ? rowOf(d, host.length) : row;
  const name = row.kind === 'picture' ? row.name : now.name;
  return (
    <div className={`group relative flex items-stretch rounded-md border ${there && host.state.picked === d.id ? 'border-indigo-400/70 bg-indigo-500/10' : 'border-white/[0.08] bg-white/[0.03]'} ${there ? '' : 'opacity-55'}`}>
      <button type="button" disabled={!there} onClick={() => host.pick(row.draft)} title={there ? 'Pick it: the playhead goes to it, the Inspector shows it' : undefined} className="flex-1 min-w-0 flex items-center gap-2 p-1.5 text-left cursor-default">
        {row.picture ? (
          <Thumb file={row.picture} className="shrink-0 w-11 h-7 rounded-[4px]" />
        ) : (
          <span className="shrink-0 w-11 h-7 rounded-[4px] bg-fuchsia-500/20 text-fuchsia-200 grid place-items-center">
            {row.kind === 'animation' ? <Sparkles className="w-3.5 h-3.5" /> : <Type className="w-3.5 h-3.5" />}
          </span>
        )}
        <span className="min-w-0">
          <span className="block truncate text-[12px] text-slate-100">{name || 'Picture'}</span>
          <span className="block truncate text-[11px] text-slate-400 tabular-nums">{now.detail}</span>
        </span>
      </button>
      {there && (
        <button type="button" disabled={Boolean(host.state.busy)} onClick={() => host.chat.drop(row.draft)} aria-label={`Take back ${name}`} title="Take only this back" className="shrink-0 w-7 grid place-items-center text-slate-500 hover:text-white disabled:opacity-40 cursor-default">
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};

/** A format put on the video by a reply: what it set, and off again. */
const FormatRow: React.FC<{ m: Extract<ChatMessage, { who: 'app' }>; host: EditChatHost }> = ({ m, host }) => {
  const { id, name, done, off } = m.format!;
  const on = host.formatRow === m.id;
  // Kept or taken back with the rest of its reply, which says so below it; changed on the Format page or by Ctrl + Z, it says so itself.
  const gone = off ? m.state !== 'back' : m.state === 'draft' && !on && host.formatKept !== id;
  const kept = !off && m.state === 'draft' && !on && !gone;
  return (
    <div className={`relative flex items-stretch rounded-md border ${on ? 'border-indigo-400/70 bg-indigo-500/10' : 'border-white/[0.08] bg-white/[0.03] opacity-55'}`}>
      <div className="flex-1 min-w-0 flex items-start gap-2 p-1.5">
        <span className="shrink-0 w-11 h-7 rounded-[4px] bg-indigo-500/20 text-indigo-200 grid place-items-center">
          <ClipboardList className="w-3.5 h-3.5" aria-hidden="true" />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[12px] text-slate-100">{name}</span>
          <span className="block text-[11px] leading-4 text-slate-400 [overflow-wrap:anywhere]">{gone ? 'Not on the video now' : kept ? 'In the project' : done.join(' · ')}</span>
        </span>
      </div>
      {on && (
        <button type="button" disabled={Boolean(host.state.busy)} onClick={host.formatOff} aria-label={`Take off ${name}`} title="Take this format off again" className="shrink-0 w-7 grid place-items-center text-slate-500 hover:text-white disabled:opacity-40 cursor-default">
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};

const Said: React.FC<{ m: ChatMessage; host: EditChatHost; last: boolean }> = ({ m, host, last }) => {
  if (m.who === 'user')
    return (
      <div className="self-end max-w-[88%] flex flex-col items-end gap-1">
        <div className="rounded-xl rounded-br-[4px] bg-indigo-500/25 px-2.5 py-1.5 text-[12px] leading-[18px] text-slate-50 whitespace-pre-wrap [overflow-wrap:anywhere]">{m.text}</div>
        <div className="text-[11px] text-slate-500 text-right">{m.tags.join(' · ')}</div>
      </div>
    );
  const live = m.state === 'draft';
  const pictures = m.rows.flatMap((r) => {
    const d = host.chat.draft(r.draft);
    return live && d?.kind === 'picture' && d.versions.length > 1 ? [d] : [];
  });
  return (
    <div className="flex flex-col gap-1.5">
      {m.text && <p className="text-[12px] leading-[18px] text-slate-200 whitespace-pre-wrap [overflow-wrap:anywhere]">{m.text}</p>}
      {m.format && <FormatRow m={m} host={host} />}
      {m.rows.map((r) => (
        <Row key={r.draft} row={r} host={host} live={live} />
      ))}
      {last && pictures.map((d) => <Versions key={d.id} d={d} chat={host.chat} />)}
      {m.warn.map((w, n) => (
        <p key={n} className="text-[11px] leading-4 text-amber-200/90 border-l-2 border-amber-300/50 pl-2 [overflow-wrap:anywhere]">
          {w}
        </p>
      ))}
      {(m.state === 'kept' || m.state === 'back') && <span className="text-[11px] text-slate-500">{m.state === 'kept' ? 'In the project' : 'Taken back'}</span>}
    </div>
  );
};

const EXAMPLES = ['এই রিলটা “Quote” ফরম্যাটে করো', 'এই লাইনে নদীর ছবি দাও, ধীরে জুম করো, ওপরে হলুদ লেখা দাও', 'একটা প্রদীপ জ্বলে উঠুক, সোনালি আলো উড়ুক, লেখা “শুভ দীপাবলি”', 'इस लाइन पर सूर्योदय की तस्वीर लगाओ', 'Remove the pole from this frame'];

export const EditChatPanel: React.FC<{ host: EditChatHost; /** Opens the animations the user kept. */ onMine?: () => void; /** Whether any was kept; if not, the ready titles are offered. */ hasMine?: () => boolean }> = ({ host, onMine, hasMine }) => {
  const { chat, state: s } = host;
  const [say, setSayNow] = useState(chat.typed);
  const setSay = (words: string) => {
    chat.typed = words;
    setSayNow(words);
  };
  const [models, setModels] = useState<GenerationModels | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    // Without the list the saved model is used: the choice is just not shown.
    getGenerationModels('image', ctrl.signal).then(setModels, () => {});
    return () => ctrl.abort();
  }, []);
  useEffect(() => {
    // Without them the chat has only the formats that come with Dhvani.
    void loadFormats().catch(() => {});
  }, []);
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [s.messages.length, s.busy]);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const b = box.current;
    if (!b) return;
    b.style.height = 'auto';
    b.style.height = `${Math.min(132, b.scrollHeight)}px`;
  }, [say]);
  const picker = useRef<HTMLInputElement>(null);
  const send = async () => {
    const words = say;
    if (!words.trim() || s.busy) return;
    setSay('');
    // Not taken: it is back in the box, unless something else is typed there by now.
    if (!(await host.send(words)) && !chat.typed.trim()) setSay(words);
  };
  const drafts = s.drafts.length + (host.formatRow ? 1 : 0);
  const fit = models ? modelsFor(models.models, 'image').fit : [];
  const lastApp = s.messages.map((m) => m.who).lastIndexOf('app');
  return (
    <>
      <div ref={log} role="log" aria-label="Chat" className="flex-1 min-h-0 overflow-y-auto custom-scrollbar flex flex-col gap-3 p-2.5 [&>*]:shrink-0">
        {s.messages.length === 0 && (
          <div className="mt-auto flex flex-col gap-1.5">
            {EXAMPLES.map((x) => (
              <button key={x} type="button" onClick={() => { setSay(x); box.current?.focus(); }} className="self-start text-left rounded-lg border border-white/[0.08] px-2.5 py-1.5 text-[12px] leading-[18px] text-slate-300 hover:text-white hover:bg-white/[0.05] cursor-default">
                {x}
              </button>
            ))}
          </div>
        )}
        {s.messages.map((m, n) => (
          <Said key={m.id} m={m} host={host} last={n === lastApp} />
        ))}
        {s.busy && (
          <div role="status" className="flex items-center gap-2 text-[12px] text-slate-300">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-300" />
            <span className="flex-1 min-w-0 truncate">{s.busy}</span>
            <button type="button" onClick={() => chat.stop()} className="h-6 px-2 rounded-md border border-white/10 inline-flex items-center gap-1 text-[11px] text-slate-200 hover:bg-white/[0.07] cursor-default">
              <Square className="w-2.5 h-2.5 fill-current" />
              Stop
            </button>
          </div>
        )}
      </div>
      {drafts > 0 && (
        <div className="shrink-0 flex items-center gap-2 px-2.5 py-1.5 border-t border-edge bg-indigo-500/10">
          <span className="flex-1 min-w-0 truncate text-[11px] text-slate-200" title="Nothing of it stays until you keep it">
            {drafts} not kept yet
          </span>
          <button type="button" onClick={host.undoAll} className="h-7 px-2.5 rounded-md border border-[#2a2c31] text-[12px] text-slate-200 hover:bg-slate-800 whitespace-nowrap cursor-default">
            Undo all
          </button>
          <button type="button" onClick={host.keep} disabled={Boolean(s.busy)} className="h-7 px-3 rounded-md bg-indigo-500 hover:bg-indigo-400 text-[12px] font-semibold text-white disabled:opacity-40 disabled:hover:bg-indigo-500 inline-flex items-center gap-1 cursor-default">
            <Check className="w-3.5 h-3.5" />
            Keep
          </button>
        </div>
      )}
      <div className="shrink-0 flex flex-col gap-1.5 p-2 border-t border-edge">
        {s.note && (
          <p role="status" className="text-[11px] leading-4 text-slate-300 [overflow-wrap:anywhere]">
            {s.note}
          </p>
        )}
        {s.offline && onMine && (
          <button type="button" onClick={onMine} className="self-start h-7 px-2.5 rounded-md border border-[#2a2c31] inline-flex items-center gap-1.5 text-[12px] text-slate-200 hover:bg-slate-800 cursor-default">
            <Sparkles className="w-3.5 h-3.5" />
            {hasMine?.() === false ? 'Titles' : 'My animations'}
          </button>
        )}
        <div className="rounded-lg border border-[#2a2c31] bg-[#0b0c0e] focus-within:border-indigo-400">
          <div className="flex flex-wrap gap-1 px-1.5 pt-1.5">
            <span className={`${chip} min-w-[6.75rem] border-white/10 text-slate-300 tabular-nums`} title={host.here ? host.here.text : 'No line is spoken at the playhead'}>
              {s.frame ? `Frame at ${secs(s.frame.t)}` : host.here ? `Line ${host.here.n} · ${secs(host.playhead)}` : secs(host.playhead)}
              {s.frame && <Off label="Take the frame away" onClick={() => chat.set({ frame: null })} />}
            </span>
            {s.mark && (
              <span className={`${chip} border-amber-300/40 text-amber-100`}>
                Marked place
                <Off label="Take the mark away" onClick={() => chat.set({ mark: null })} />
              </span>
            )}
            {s.reference && (
              <span className={`${chip} border-white/10 text-slate-200`}>
                <Thumb file={s.reference} className="w-6 h-4 rounded-[2px]" />
                <span className="truncate max-w-[110px]">{s.reference.name}</span>
                <Off label="Take the picture away" onClick={() => chat.set({ reference: null })} />
              </span>
            )}
          </div>
          <textarea
            ref={box}
            value={say}
            rows={2}
            aria-label="Say what you want on the video"
            placeholder="Say what you want on the video"
            onChange={(e) => setSay(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              // Enter while a word is still being put together (an Indian keyboard) only finishes the word.
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send();
              }
            }}
            className="block w-full resize-none bg-transparent px-2 py-1.5 text-[12px] leading-[18px] text-slate-100 placeholder:text-slate-500 focus:outline-none custom-scrollbar"
          />
          <div className="flex items-center gap-0.5 p-1">
            <button type="button" className={tool} aria-pressed={Boolean(s.reference)} onClick={() => picker.current?.click()} title="Add a picture of your own to go by: its colours, its light, or a thing in it">
              <ImagePlus className="w-3.5 h-3.5" />
              Picture
            </button>
            <button type="button" className={tool} aria-pressed={Boolean(s.frame)} disabled={!host.canFrame && !s.frame} onClick={() => void host.frame()} title={host.canFrame || s.frame ? 'Change the video’s own picture at the playhead. It becomes a still picture over the video' : 'No moving video shows at the playhead'}>
              <Frame className="w-3.5 h-3.5" />
              Frame
            </button>
            <button type="button" className={tool} aria-pressed={s.marking} onClick={() => chat.set({ marking: !s.marking })} title="Drag over a place on the picture: only that place changes">
              <SquareDashedMousePointer className="w-3.5 h-3.5" />
              Mark
            </button>
            <span className="flex-1" />
            <button type="button" onClick={() => void send()} disabled={!say.trim() || Boolean(s.busy)} aria-label="Send" title="Send (Enter) · Shift + Enter for a new line" className="w-7 h-7 rounded-md bg-indigo-500 hover:bg-indigo-400 text-white grid place-items-center disabled:opacity-40 disabled:hover:bg-indigo-500 cursor-default">
              <ArrowUp className="w-4 h-4" />
            </button>
          </div>
        </div>
        {/* There from the start: coming in with the models it pushed the box up */}
          <Select
            size="sm"
            className="w-full"
            disabled={fit.length === 0}
            ariaLabel="Picture model"
            title="The model that makes and changes pictures"
            value={fit.includes(host.model) ? host.model : ''}
            onChange={host.setModel}
            options={[{ value: '', label: models?.saved.image ? `Saved: ${short(models.saved.image)}` : 'The saved picture model' }, ...fit.map((m) => ({ value: m, label: short(m) }))]}
          />
        <input
          ref={picker}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) chat.set(isImageFile(file) ? { reference: file, note: '' } : { note: 'Use a PNG, JPEG or WebP picture.' });
          }}
        />
      </div>
    </>
  );
};
const short = (model: string) => model.replace(/^.*\//, '');
const Off: React.FC<{ label: string; onClick: () => void }> = ({ label, onClick }) => (
  <button type="button" aria-label={label} title={label} onClick={onClick} className="-mr-0.5 w-4 h-4 rounded grid place-items-center text-slate-400 hover:text-white hover:bg-white/10 cursor-default">
    <X className="w-3 h-3" />
  </button>
);

/** The panel's button in its head: an empty chat. */
export const NewChatButton: React.FC<{ host: EditChatHost }> = ({ host }) =>
  host.state.messages.length === 0 ? null : (
    <button type="button" onClick={host.fresh} className="h-6 px-1.5 shrink-0 rounded inline-flex items-center gap-1 text-[11px] text-slate-300 hover:text-white hover:bg-slate-800 whitespace-nowrap cursor-default">
      <Plus className="w-3.5 h-3.5" />
      New chat
    </button>
  );

/* ---------- the Inspector, while a draft is picked ---------- */

const field = 'w-full rounded-md border border-[#2a2c31] bg-[#0b0c0e] px-2 text-[12px] text-slate-100 focus:outline-none focus:border-indigo-400';
const Line: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="grid grid-cols-[4.6rem_minmax(0,1fr)] items-center gap-2">
    <span className="text-right text-[11px] text-slate-400">{label}</span>
    <div className="min-w-0">{children}</div>
  </div>
);
/** A number typed, taken on Enter or when the field is left. */
const Num: React.FC<{ value: number; min: number; max: number; step: number; label: string; unit?: string; onChange: (v: number) => void }> = ({ value, min, max, step, label, unit, onChange }) => {
  const shown = String(Math.round(value * 100) / 100);
  const [typed, setTyped] = useState<string | null>(null);
  const take = () => {
    const n = Number(typed);
    if (typed !== null && typed.trim() && Number.isFinite(n) && typed !== shown) onChange(Math.min(max, Math.max(min, n)));
    setTyped(null);
  };
  return (
    <span className="flex items-center gap-1.5 text-[11px] text-slate-400">
      <input type="number" min={min} max={max} step={step} value={typed ?? shown} aria-label={label} onChange={(e) => setTyped(e.target.value)} onBlur={take} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') take(); }} className={`${field} h-7 !w-20 tabular-nums`} />
      {unit}
    </span>
  );
};

const PictureCard: React.FC<{ d: PictureDraft; host: EditChatHost }> = ({ d, host }) => {
  const clip = clipOf(d, host.length);
  const end = videoInsertEnd(clip, host.length);
  const move = (step: { zoom?: ChatZoom; start?: number; end?: number }) => host.chat.put(movePicture(d, step, host.state.drafts, host.place()));
  return (
    <InspectorCard icon={ImageIcon} title="Picture">
      <div className="flex flex-col gap-2">
        <Thumb file={d.versions[d.at].file} className="w-full aspect-video rounded-md" />
        {d.versions.length > 1 && <Versions d={d} chat={host.chat} />}
        <Line label="Moves">
          <Select size="sm" className="w-full" ariaLabel="How it moves" value={d.zoom ?? 'own'} onChange={(zoom) => zoom !== 'own' && move({ zoom: zoom as ChatZoom })} options={[...(d.zoom === null ? [{ value: 'own', label: d.base ? 'As it was' : 'As the video' }] : []), ...CHAT_ZOOMS.map((z) => ({ value: z.id, label: z.label }))]} searchable={false} />
        </Line>
        <Line label="Starts">
          <Num label="Starts at, seconds" value={clip.start} min={0} max={Math.max(0, host.length - 0.5)} step={0.1} unit="s" onChange={(start) => move({ start })} />
        </Line>
        <Line label="Shows for">
          <Num label="Shows for, seconds" value={end - clip.start} min={0.5} max={Math.max(0.5, host.length - clip.start)} step={0.1} unit="s" onChange={(long) => move({ end: clip.start + long })} />
        </Line>
      </div>
    </InspectorCard>
  );
};
const TextCard: React.FC<{ d: TextDraft; host: EditChatHost }> = ({ d, host }) => {
  const t = d.item;
  const set = (patch: Partial<TextItem>, fit = false) => host.chat.put({ ...d, item: fit ? fitToPicture({ ...t, ...patch }, host.place().aspect) : { ...t, ...patch } });
  return (
    <InspectorCard icon={Type} title="Text">
      <div className="flex flex-col gap-2">
        <textarea value={t.text} rows={3} aria-label="Words" onChange={(e) => set({ text: e.target.value })} onKeyDown={(e) => e.stopPropagation()} className={`${field} py-1 leading-5 resize-none`} />
        <Line label="Colour">
          <ColorPicker value={t.color} onChange={(color) => set({ color })} label="Colour" />
        </Line>
        <Line label="Size">
          <Num label="Size, per cent of the picture’s height" value={t.size} min={2} max={30} step={0.5} unit="%" onChange={(size) => set({ size }, true)} />
        </Line>
        <Line label="Height">
          <input type="range" min={0.03} max={0.97} step={0.005} value={t.y} aria-label="How far down the picture" onChange={(e) => set({ y: Number(e.target.value) })} className="w-full accent-indigo-400" />
        </Line>
        <Line label="Starts">
          <Num label="Starts at, seconds" value={t.start} min={0} max={Math.max(0, host.length - 0.5)} step={0.1} unit="s" onChange={(start) => set({ start, end: Math.min(host.length, start + t.end - t.start) })} />
        </Line>
        <Line label="Shows for">
          <Num label="Shows for, seconds" value={t.end - t.start} min={0.5} max={Math.max(0.5, host.length - t.start)} step={0.1} unit="s" onChange={(long) => set({ end: t.start + long })} />
        </Line>
      </div>
    </InspectorCard>
  );
};
/** An animation: its words, fonts and colours, and when it shows. How it moves is changed by saying so, or in Motion once it is kept. */
const AnimationCard: React.FC<{ d: TextDraft; host: EditChatHost }> = ({ d, host }) => {
  const t = d.item;
  const set = (patch: Partial<TextItem>) => host.chat.put({ ...d, item: { ...t, ...patch } });
  return (
    <>
      <CompControlsCard comp={t.comp!} onChange={(comp) => host.chat.put({ ...d, item: withComp(t, comp) })} />
      <InspectorCard icon={Sparkles} title="Animation">
        <div className="flex flex-col gap-2">
          <Line label="Starts">
            <Num label="Starts at, seconds" value={t.start} min={0} max={Math.max(0, host.length - 1)} step={0.1} unit="s" onChange={(start) => set({ start, end: Math.max(start + 1, Math.min(host.length, start + t.end - t.start)) })} />
          </Line>
          <Line label="Shows for">
            <Num label="Shows for, seconds" value={t.end - t.start} min={1} max={Math.max(1, host.length - t.start)} step={0.1} unit="s" onChange={(long) => set({ end: t.start + long })} />
          </Line>
        </div>
      </InspectorCard>
    </>
  );
};
export const ChatDraftInspector: React.FC<{ d: ChatDraft; host: EditChatHost }> = ({ d, host }) => (
  <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-2 flex flex-col gap-2 [&>*]:shrink-0">
    <p className="px-1 text-[11px] text-slate-400">Draft, not in the project yet.{host.state.busy ? ' Something is being made: it can still be changed here.' : ''}</p>
    {d.kind === 'picture' ? <PictureCard key={d.id} d={d} host={host} /> : d.item.comp ? <AnimationCard key={d.id} d={d} host={host} /> : <TextCard key={d.id} d={d} host={host} />}
  </div>
);
/** Whether the picked draft has something to compare with. */
export const comparable = (d: ChatDraft | null): d is PictureDraft => d?.kind === 'picture' && Boolean(beforeOf(d));

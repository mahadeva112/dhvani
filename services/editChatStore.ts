/*
 * One project's Chat in Video edit: what was said, the drafts, and the one
 * request that may be running. It lives outside the editor's screen, so
 * another step of the app can be opened while a picture is being made, and
 * the drafts are still there on the way back. It is kept until the app is
 * closed; only Keep puts anything into the project. A format is the one thing
 * that goes on the project at once, as on the Format page: it is there to be
 * looked at, and comes off again whole until it is kept.
 */

import {
  addVersion,
  animationDraft,
  animationMoved,
  animationSpan,
  askChat,
  askPicture,
  clipOf,
  clipsWithDrafts,
  framePicture,
  keepDrafts,
  markOnPicture,
  markWords,
  moveAt,
  movePicture,
  newPicture,
  pictureFrom,
  textFrom,
  textsWithDrafts,
  type ChatAnswer,
  type ChatStep,
  type ChatDraft,
  type ChatFormatOn,
  type ChatFormatPut,
  type ChatPlace,
  type Mark,
  type PictureDraft,
} from './editChat.ts';
import { animationName, compSize, isOffline, makeAnimation, OFFLINE, openUnder } from './chatAnimation.ts';
import { changedPicture, cutToShape, shapeOf, toSend } from './editChatPictures.ts';
import type { EditFormat, PutResult } from './formats.ts';
import { explainGenerationError } from './generationErrors.ts';
import { saidWords, SayError } from './sayIt.ts';
import type { TextItem } from './textOverlay.ts';
import { videoInsertEnd, type VideoInsert } from './videoEdit.ts';

/** The video's own picture at a moment, and how the clip it came from sits. */
export interface FrameShot {
  file: File;
  /** The moment on the timeline. */
  t: number;
  look: Partial<Pick<VideoInsert, 'transform' | 'crop'>>;
}
/** What was changed, under a reply: a click picks it. */
export interface ChatRow {
  /** The draft's id. */
  draft: string;
  kind: 'picture' | 'text' | 'animation';
  name: string;
  detail: string;
  /** The picture as this reply left it. */
  picture?: File;
}
export type ChatMessage =
  | { id: string; who: 'user'; text: string; tags: string[] }
  | { id: string; who: 'app'; text: string; rows: ChatRow[]; /** The format it put on the video. */ format?: ChatFormatPut; warn: string[]; state: 'draft' | 'kept' | 'back' | null };
export interface ChatState {
  messages: ChatMessage[];
  drafts: ChatDraft[];
  /** The draft the Inspector shows. */
  picked: string | null;
  busy: string | null;
  mark: Mark | null;
  /** A mark being drawn on the Viewer. */
  marking: boolean;
  frame: FrameShot | null;
  reference: File | null;
  /** Under the box: what could not be done, or what Keep did. */
  note: string;
  /** The AI could not be reached: the user's own animations are offered instead. */
  offline: boolean;
}
/** What the editor lends a request; read anew at every step, as the project may change meanwhile. */
export interface ChatDesk {
  place: ChatPlace;
  /** The clip or text picked in the project. */
  pickedId: string | null;
  /** V1's (or the video over it) picture at a moment; null where there is none. */
  takeFrame: ((t: number) => Promise<FrameShot>) | null;
  /** The picture model; '' for the saved one. */
  model: string;
  /** Formats on the whole timeline; null where they cannot go (a nested timeline). */
  formats: ChatFormats | null;
}
export interface ChatFormats {
  /** The project and its timeline: said of one, a format never goes on another opened meanwhile. */
  where: string;
  all: () => EditFormat[];
  /** The one on the video that is not kept yet. */
  on: ChatFormatOn | null;
  /** Puts one on, in the place of the one that is tried. Null when another project or timeline was opened meanwhile. */
  use: (format: EditFormat, words: { title: string; sub: string }, signal: AbortSignal) => Promise<PutResult | null>;
  off: () => void;
}

const EMPTY: ChatState = { messages: [], drafts: [], picked: null, busy: null, mark: null, marking: false, frame: null, reference: null, note: '', offline: false };
const newId = () => crypto.randomUUID();
const secs = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const span = (start: number, end: number) => `${secs(start)} to ${secs(end)}`;
const ZOOM_WORDS = { in: 'slowly closer', out: 'slowly away', left: 'gliding left', right: 'gliding right', none: '' } as const;

export const rowOf = (d: ChatDraft, length: number): ChatRow => {
  if (d.kind === 'text' && d.item.comp) return { draft: d.id, kind: 'animation', name: animationName(d.item), detail: span(d.item.start, d.item.end) };
  if (d.kind === 'text') return { draft: d.id, kind: 'text', name: d.item.text.replace(/\s+/g, ' '), detail: span(d.item.start, d.item.end) };
  const clip = clipOf(d, length);
  const now = d.versions[d.at];
  return {
    draft: d.id,
    kind: 'picture',
    name: now.name || 'Picture',
    detail: [`V${clip.track ?? 2}`, span(clip.start, videoInsertEnd(clip, length)), d.zoom ? ZOOM_WORDS[d.zoom] : ''].filter(Boolean).join(' · '),
    picture: now.file,
  };
};

export class EditChat {
  private state: ChatState = EMPTY;
  private listeners = new Set<() => void>();
  private asking: AbortController | null = null;
  /** What is typed: kept here, so a key pressed draws nothing but the box. */
  typed = '';

  get = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  set(patch: Partial<ChatState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  draft = (id: string | null) => this.state.drafts.find((d) => d.id === id) ?? null;
  /** A draft changed by hand, or put in. */
  put(d: ChatDraft) {
    const { drafts } = this.state;
    this.set({ drafts: drafts.some((x) => x.id === d.id) ? drafts.map((x) => (x.id === d.id ? d : x)) : [...drafts, d] });
  }
  /** One draft taken back; the replies that have no draft left say so. */
  drop(id: string) {
    const drafts = this.state.drafts.filter((d) => d.id !== id);
    const there = new Set(drafts.map((d) => d.id));
    this.set({
      drafts,
      picked: this.state.picked === id ? null : this.state.picked,
      messages: this.state.messages.map((m) => (m.who === 'app' && m.state === 'draft' && !(m.format && !m.format.off) && !m.rows.some((r) => there.has(r.draft)) ? { ...m, state: 'back' as const } : m)),
    });
  }
  undoAll() {
    this.stop();
    this.formatGone();
    this.set({ drafts: [], picked: null, note: '', messages: this.state.messages.map((m) => (m.who === 'app' && m.state === 'draft' ? { ...m, state: 'back' as const } : m)) });
  }
  /** The message whose format is the one on the video; null when that one was not put there here. */
  formatRow = (on: ChatFormatOn | null): string | null => (on && this.state.messages.filter((m) => m.who === 'app' && m.state === 'draft' && m.format && !m.format.off && m.format.id === on.id).at(-1)?.id) || null;
  /** The format on the video goes, or gives its place to another: the replies that put one there say so. */
  private formatGone() {
    const there = new Set(this.state.drafts.map((d) => d.id));
    this.set({
      messages: this.state.messages.map((m) =>
        m.who === 'app' && m.state === 'draft' && m.format && !m.format.off ? { ...m, format: { ...m.format, off: true }, state: m.rows.some((r) => there.has(r.draft)) ? ('draft' as const) : ('back' as const) } : m
      ),
    });
  }
  /** Takes the format off the video again. */
  formatOff(formats: ChatFormats) {
    formats.off();
    this.formatGone();
  }
  /** The drafts as they go into the project now; `done` once they are in. */
  kept(place: ChatPlace): { clips: VideoInsert[]; texts: TextItem[]; last: ChatDraft | null } {
    return { ...keepDrafts(this.state.drafts, place.clips, place.texts, place.length, place.tracks), last: this.draft(this.state.picked) ?? this.state.drafts.at(-1) ?? null };
  }
  /** `formatRow`: the message whose format is on the video. */
  done(formatRow: string | null = null) {
    this.set({
      drafts: [],
      picked: null,
      note: 'In the project now. Ctrl + Z takes it back.',
      // A format gone since (Ctrl + Z, the Format page) was not kept with the rest.
      messages: this.state.messages.map((m) => (m.who === 'app' && m.state === 'draft' ? (m.format && !m.format.off && m.id !== formatRow ? { ...m, format: { ...m.format, off: true }, state: m.rows.length ? ('kept' as const) : ('back' as const) } : { ...m, state: 'kept' as const }) : m)),
    });
  }
  /** An empty chat; not while there are changes to keep or undo. */
  fresh() {
    if (this.state.drafts.length) return this.set({ note: 'Keep or undo the changes first.' });
    this.stop();
    this.set(EMPTY);
  }
  stop() {
    this.asking?.abort();
    this.asking = null;
    if (this.state.busy) this.set({ busy: null });
  }

  /** True when something came of it: the box can be emptied. */
  async send(words: string, desk: () => ChatDesk): Promise<boolean> {
    const say = words.trim();
    if (!say || this.state.busy) return false;
    const ctrl = new AbortController();
    const { signal } = ctrl;
    this.asking = ctrl;
    const { mark, frame, reference, messages } = this.state;
    const lent = desk();
    // The playhead as it was when it was said: it may play on meanwhile.
    const playhead = frame?.t ?? lent.place.playhead;
    const place = (): ChatPlace => ({ ...desk().place, playhead });
    const line = place().lines.find((l) => playhead >= l.start && playhead < l.end);
    const tags = [frame ? `Frame at ${secs(frame.t)}` : line ? `Line ${line.n} · ${secs(playhead)}` : secs(playhead), mark ? 'Marked place' : '', reference ? reference.name : ''].filter(Boolean);
    const mine: ChatMessage = { id: newId(), who: 'user', text: say, tags };
    this.set({ messages: [...messages, mine], busy: 'Reading what you said', note: '', offline: false, marking: false });

    const rows = new Map<string, ChatRow>();
    const warn: string[] = [];
    let format: ChatFormatPut | undefined;
    const answerWith = (text: string) => {
      const made = [...rows.values()];
      this.set({ messages: [...this.state.messages, { id: newId(), who: 'app', text, rows: made, ...(format && { format }), warn, state: made.length || format ? 'draft' : null }] });
    };
    let answer: ChatAnswer | null = null;
    try {
      answer = await askChat(
        {
          say,
          before: talk(messages),
          drafts: this.state.drafts,
          pickedId: this.state.picked ?? lent.pickedId,
          frame: Boolean(frame),
          canFrame: Boolean(frame || lent.takeFrame),
          marked: mark,
          reference: Boolean(reference),
          formats: lent.formats?.all() ?? [],
          formatOn: lent.formats?.on ?? null,
        },
        place(),
        signal
      );
      signal.throwIfAborted();
      const pictures = answer.steps.filter((s) => s.do === 'picture' || s.do === 'edit').length;
      let nth = 0;
      const sent = reference && answer.steps.some((s) => s.do === 'picture' || s.do === 'edit' || (s.do === 'animate' && s.brief)) ? await toSend(reference) : undefined;
      const saidAll = [...messages.flatMap((m) => (m.who === 'user' ? [m.text] : [])), say].join('\n');
      for (const step of answer.steps) {
        signal.throwIfAborted();
        try {
          if (step.do === 'format' || step.do === 'formatOff') {
            const put = await this.format(step, lent.formats, desk, signal, saidAll, warn);
            if (put) format = put;
            continue;
          }
          if (step.do === 'picture' || step.do === 'edit') {
            nth++;
            this.set({ busy: `${step.do === 'edit' ? 'Changing' : 'Making'} the picture${pictures > 1 ? ` (${nth} of ${pictures})` : ''}` });
          }
          const d = await this.take(step, { desk, place, signal, mark, frame, reference: sent, say, said: saidAll, warn });
          signal.throwIfAborted();
          if (d) {
            this.put(d);
            this.set({ picked: d.id });
            rows.set(d.id, rowOf(d, place().length));
          }
        } catch (err) {
          if (signal.aborted) throw err;
          if (isOffline(err)) this.set({ offline: true });
          warn.push(problem(err, step.do === 'picture' || step.do === 'edit'));
        }
      }
      warn.push(...answer.not.map((s) => `Not done: ${s}`));
      if (answer.lost && !answer.not.length) warn.push('A part of it could not be done. Say it another way.');
      const nothing = answer.steps.length === 0;
      const takesAway = answer.steps.every((s) => s.do === 'remove' || s.do === 'formatOff');
      const said = rows.size || format || takesAway ? answer.reply : 'Nothing was changed.';
      // Part of it done, part of it still a question: both are said.
      answerWith(nothing ? answer.ask || answer.reply || 'I could not tell what to do. Say it another way.' : [said, answer.ask].filter(Boolean).join('\n'));
      // Used once: the next sentence is about something else, unless they are given again.
      if (rows.size) this.set({ mark: null, frame: null, reference: null });
      return !nothing || Boolean(answer.ask);
    } catch (err) {
      if (signal.aborted) {
        if (rows.size || format) answerWith('Stopped. What was made before that is here.');
        else this.set({ messages: this.state.messages.filter((m) => m !== mine) });
        return rows.size > 0 || Boolean(format);
      }
      // Nothing came back: what was said goes back in the box.
      this.set({ messages: this.state.messages.filter((m) => m !== mine), note: isOffline(err) ? OFFLINE : err instanceof Error ? err.message : String(err), offline: isOffline(err) });
      return false;
    } finally {
      if (this.asking === ctrl) {
        this.asking = null;
        this.set({ busy: null });
      }
    }
  }

  /** A format put on the video, or the one there taken off. */
  private async format(step: Extract<ChatStep, { do: 'format' | 'formatOff' }>, lent: ChatFormats | null, desk: () => ChatDesk, signal: AbortSignal, said: string, warn: string[]): Promise<ChatFormatPut | null> {
    if (!lent) throw new Error('Formats go on a whole timeline. Go back to the timeline this one is in.');
    const formats = desk().formats;
    if (formats?.where !== lent.where) throw new Error(ELSEWHERE);
    if (step.do === 'formatOff') {
      this.formatOff(formats);
      return null;
    }
    const f = formats.all().find((x) => x.id === step.of);
    if (!f) throw new Error('That format is not there any more.');
    this.set({ busy: `Putting on ${f.name}` });
    // A title says what the user said, never the model's own words.
    const title = saidWords(step.title, said) ?? '';
    const put = await formats.use(f, { title, sub: title ? (saidWords(step.sub, said) ?? '') : '' }, signal);
    if (!put) throw new Error(ELSEWHERE);
    this.formatGone();
    warn.push(...put.needs.map((n) => (n.row === 'title' ? 'The title has no words yet: say them in quotes.' : n.text)));
    if (f.rules) warn.push(`${f.name} also says this, which is yours to do: ${f.rules}`);
    return { id: f.id, name: f.name, done: put.done };
  }

  /** One step made: the draft it leaves, or null when it left none. */
  private async take(
    step: Exclude<ChatStep, { do: 'format' | 'formatOff' }>,
    how: { desk: () => ChatDesk; place: () => ChatPlace; signal: AbortSignal; mark: Mark | null; frame: FrameShot | null; reference?: string; say: string; said: string; warn: string[] }
  ): Promise<ChatDraft | null> {
    const { desk, place, signal, mark, reference, said, warn } = how;
    const model = desk().model || undefined;
    const { aspect } = place();
    if (step.do === 'remove') {
      this.drop(step.of);
      return null;
    }
    if (step.do === 'picture') {
      const blob = await askPicture({ prompt: step.prompt, aspect, model, reference }, signal);
      return newPicture(await cutToShape(blob, aspect, step.name), step.name, step, this.state.drafts, place(), newId);
    }
    if (step.do === 'animate') {
      const on = step.of ? (textsWithDrafts(this.state.drafts, place().texts).find((t) => t.id === step.of) ?? null) : null;
      if (step.of && !on?.comp) throw new Error('That animation is not there any more.');
      const baseOf = () => {
        const was = this.draft(step.of);
        return was?.kind === 'text' ? was.base : on;
      };
      const when = on ? animationMoved(on, step, place().length) : animationSpan(step, place());
      if (on && !step.brief) return { kind: 'text', id: on.id, item: { ...on, ...when }, base: baseOf() };
      const seconds = Math.round((when.end - when.start) * 1000) / 1000;
      // The picture it lies on, so that it can be read there; an animation is made without it too.
      const shot = how.frame ?? (await desk().takeFrame?.((when.start + when.end) / 2).catch(() => null)) ?? null;
      signal.throwIfAborted();
      const under = await openUnder(shot?.file ?? null);
      try {
        const { comp, warn: more } = await makeAnimation(
          {
            say: how.say,
            brief: step.brief,
            ...(on?.comp ? { w: on.comp.w, h: on.comp.h } : compSize(aspect)),
            seconds,
            spoken: place().lines.filter((l) => l.start < when.end && l.end > when.start).map((l) => l.text),
            marked: mark ? markWords(mark) : '',
            overVideo: Boolean(under) || place().clips.some((c) => c.start < when.end && videoInsertEnd(c, place().length) > when.start),
            reference,
          },
          { was: on?.comp, said, under, signal, onBusy: (busy) => this.set({ busy }) }
        );
        warn.push(...more);
        // As it is by now: its time or place may have been changed by hand meanwhile.
        const now = on && (textsWithDrafts(this.state.drafts, place().texts).find((t) => t.id === on.id) ?? on);
        const timed = step.start !== undefined || step.end !== undefined || !now;
        return animationDraft({ ...comp, ...(!comp.name && step.name ? { name: step.name } : {}) }, timed ? when : { start: now.start, end: now.end }, place().length, now, baseOf());
      } finally {
        under?.close();
      }
    }
    if (step.do === 'text') {
      const on = step.of ? (textsWithDrafts(this.state.drafts, place().texts).find((t) => t.id === step.of) ?? null) : null;
      if (step.of && !on) throw new Error('That text is not there any more.');
      const was = this.draft(step.of);
      const { item, warn: more } = textFrom(step, on, this.state.drafts, place(), said);
      if (more) warn.push(more);
      return { kind: 'text', id: item.id, item, base: was?.kind === 'text' ? was.base : on };
    }
    if (step.do === 'edit' && step.of === 'frame') {
      const shot = how.frame ?? (await desk().takeFrame?.(place().playhead));
      if (!shot) throw new Error('There is no video picture at the playhead to change.');
      const on = mark && Object.keys(shot.look).length ? markOnPicture(mark, { zoom: 1, x: 0, y: 0, ...shot.look.transform }, await shapeOf(shot.file), aspect) : mark;
      const blob = await askPicture({ prompt: step.prompt, aspect, model, picture: await toSend(shot.file), reference, marked: on ? markWords(on) : undefined }, signal);
      const { file, redrawn } = await changedPicture(shot.file, blob, step.name, on);
      if (redrawn) warn.push(REDRAWN);
      warn.push('This is a still picture: the video does not move under it.');
      return framePicture(file, shot.file, step.name, shot.look, this.state.drafts, place(), newId);
    }
    const d = this.picture(step.of, place());
    if (step.do === 'move') return movePicture(d, step, this.state.drafts, place());
    const now = d.versions[d.at].file;
    const clip = clipOf(d, place().length);
    const t = place().playhead;
    // The mark is on what the Viewer showed: only a picture that was there is changed in that place.
    const here = mark && t >= clip.start && t < videoInsertEnd(clip, place().length);
    const on = here ? markOnPicture(mark, moveAt(clip, t), await shapeOf(now), aspect) : null;
    if (mark && !on) warn.push('The marked place is not on this picture: all of it could change.');
    const blob = await askPicture({ prompt: step.prompt, aspect: await shapeOf(now), model, picture: await toSend(now), reference, marked: on ? markWords(on) : undefined }, signal);
    const { file, redrawn } = await changedPicture(now, blob, step.name, on);
    if (redrawn) warn.push(REDRAWN);
    // As it is by now: it may have been moved by hand while the picture was made.
    return addVersion(this.picture(step.of, place()), file, step.name, newId);
  }

  /** The picture draft a step is about: one of the chat's, or the project's own taken up. */
  private picture(id: string, place: ChatPlace): PictureDraft {
    const d = this.draft(id);
    if (d?.kind === 'picture') return d;
    const own = clipsWithDrafts(this.state.drafts, place.clips, place.length).find((c) => c.id === id);
    if (!own) throw new Error('That picture is not there any more.');
    return pictureFrom(own, newId);
  }
}

const ELSEWHERE = 'Another project or timeline was opened meanwhile: the format was left as it was.';
const REDRAWN = 'The rest of the picture changed a little too: look at it with Compare.';

/** What went wrong with one step, in plain words. */
const problem = (err: unknown, picture: boolean): string => {
  const said = err instanceof Error ? err.message : String(err);
  if (isOffline(err)) return OFFLINE;
  if (err instanceof SayError || !picture) return said;
  // The gateway's own words after it are for the log.
  const cannot = /^This gateway cannot change pictures with .+? Pick another picture model under the chat box\./.exec(said);
  if (cannot) return cannot[0];
  const { title, fix } = explainGenerationError(said, 'image');
  return `The picture was not made. ${title}: ${fix}`;
};

/** The talk so far, for the model: what was said, and what it left. */
const talk = (messages: ChatMessage[]) =>
  messages.flatMap((m, n) => {
    if (m.who !== 'user') return [];
    const reply = messages[n + 1];
    const did = reply?.who === 'app' ? [reply.state === 'back' ? 'taken back by the user' : '', reply.text, reply.format ? `format ${reply.format.id} "${reply.format.name}" put on the video` : '', ...reply.rows.map((r) => `${r.kind} ${r.draft} "${r.name}" ${r.detail}`)].filter(Boolean).join('; ') : '';
    return [{ said: m.text, did }];
  });

const chats = new Map<string, EditChat>();
/** The chat of a project, the same one each time the editor opens. */
export const chatFor = (projectId: string): EditChat => {
  let chat = chats.get(projectId);
  if (!chat) chats.set(projectId, (chat = new EditChat()));
  return chat;
};

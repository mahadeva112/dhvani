import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Check, CircleAlert, Copy, Ear, Film, Link as LinkIcon, Loader2, MessageSquareText, Music, Pause, Play, Plus, RotateCcw, Upload, X } from 'lucide-react';
import { CastWindow } from './CastWindow';
import { Choice, Group, Pick, Row, Switch } from './ExportParts';
import { PageScrollLock } from './usePageScrollLock';
import { DEFAULT_LANGUAGES } from './ProHeader';
import type { Voice } from '../services/elevenLabsService';
import {
  addFiles,
  addLink,
  allowDubs,
  batchSummary,
  changeSetup,
  clearBatch,
  clearBatchProblem,
  clipUrl,
  clockText,
  closeBatchWindow,
  dropDraft,
  dubCredits,
  dubMinutes,
  dubShare,
  flagsLeft,
  followBatch,
  minutesText,
  openBatchWindow,
  pauseBatch,
  plannedDubs,
  raiseLimit,
  readLineAgain,
  readWords,
  resumeBatch,
  retryDub,
  revealDub,
  saveWords,
  skipDub,
  soundsRight,
  startBatch,
  togglePair,
  useBatchStore,
  usualLimit,
  type Batch,
  type BatchDub,
  type BatchFlag,
  type BatchStore,
  type BatchWords,
  type FileKind,
} from '../services/batchDub';
import { makeProjectFiles } from '../services/batchProject';
import './ExportFrame.css';
import './BatchDub.css';
import { StableLabel } from './StableLabel';

/*
 * "Dub many" (Mock A of docs/batch-dub-mock.html): files down, languages
 * across. The same grid is ticked before the start and shows how far each dub
 * is after it. The work is on the backend; the window only shows it, so it can
 * be closed at any time.
 */

const LANGUAGES = DEFAULT_LANGUAGES.map((l) => l.code);
const KINDS: { id: FileKind; label: string }[] = [
  { id: 'mp4', label: 'MP4' },
  { id: 'wav', label: 'WAV' },
  { id: 'srt', label: 'SRT' },
  { id: 'project', label: 'Project' },
];
const n = (value: number) => Math.round(value).toLocaleString('en-US');
/** Estimates are about, so they are said to the hundred. */
const about = (value: number) => n(Math.round(value / 100) * 100);
const many = (count: number, one: string, more = `${one}s`) => `${count} ${count === 1 ? one : more}`;

const Ring: React.FC<{ share: number }> = ({ share }) => <i className="bd-ring" aria-hidden="true" style={{ '--share': `${Math.round(share * 100)}%` } as React.CSSProperties} />;

export interface BatchDubWindowProps {
  voices: Voice[];
  voicesLoading: boolean;
  /** The app's main voice, when it is an ElevenLabs one. */
  mainVoice: string | null;
  modelId: string;
  /** Credits a character costs on that model. */
  creditFactor: number;
  /** ElevenLabs credits left; null when not known, or when the plan may go past its limit. */
  creditsLeft: number | null;
  /** Voices of the user's last dubs in a language. */
  usedVoices: (language: string) => string[];
  /** Makes a finished dub a project and opens it, or opens the one made before. */
  onOpenDub: (dub: BatchDub) => Promise<void>;
}

/* ---------- Hearing a line ---------- */

const usePlayer = () => {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const stop = useCallback(() => {
    audio.current?.pause();
    audio.current = null;
    setPlaying(null);
  }, []);
  useEffect(() => stop, [stop]);
  const play = useCallback(
    (id: string, url: string) => {
      stop();
      if (playing === id) return;
      const next = new Audio(url);
      audio.current = next;
      const over = () => audio.current === next && stop();
      next.onended = over;
      next.onerror = over;
      setPlaying(id);
      void next.play().catch(over);
    },
    [playing, stop]
  );
  return { playing, play };
};
type Player = ReturnType<typeof usePlayer>;

const LineToHear: React.FC<{ dub: BatchDub; flag: BatchFlag; player: Player }> = ({ dub, flag, player }) => {
  const id = `${dub.id}:${flag.key}`;
  const listen = (of: 'original' | 'dub', from: number, to: number) => (
    <button type="button" className="xw-b small" onClick={() => player.play(`${id}:${of}`, clipUrl(dub.id, of, from, to, flag.reads))}>
      {player.playing === `${id}:${of}` ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
      {of === 'original' ? 'Original' : 'Dub'}
    </button>
  );
  const reading = dub.busy === flag.key;
  return (
    <div className="bd-line">
      <div className="why">
        <Ear className="w-4 h-4" />
        {flag.why}
        {flag.reads ? ' · read again' : ''}
        <small className="bd-num">{clockText(flag.at)}</small>
      </div>
      {flag.source && <p className="src">{flag.source}</p>}
      {flag.dub && <p className="dub">{flag.dub}</p>}
      <div className="bd-acts">
        {listen('original', flag.from, flag.to)}
        {flag.dubFrom !== null && flag.dubTo !== null && listen('dub', flag.dubFrom, flag.dubTo)}
        {flag.read && !dub.projectId && (
          <button type="button" className="xw-b small" disabled={Boolean(dub.busy)} onClick={() => void readLineAgain(dub.id, flag.key)} title={`The same words, about ${n(Math.max(1, flag.dub.length))} credits`}>
            {reading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
            <StableLabel at={reading ? 1 : 0} align="start">{['Read again', 'Reading']}</StableLabel>
          </button>
        )}
        <button type="button" className="xw-b small" disabled={reading} onClick={() => void soundsRight(dub.id, flag.key)}>
          <Check className="w-3.5 h-3.5" />
          Sounds right
        </button>
      </div>
    </div>
  );
};

/* ---------- What a dub says of itself ---------- */

const told = (dub: BatchDub): { icon: React.ReactNode; first: string; second: string; tone: '' | 'idle' | 'look' | 'bad' } => {
  const ring = <Ring share={dubShare(dub)} />;
  const dot = <i className="bd-dot" aria-hidden="true" />;
  const left = flagsLeft(dub).length;
  switch (dub.state) {
    case 'wait':
      return { icon: dot, first: 'Waiting', second: '', tone: 'idle' };
    case 'translating':
      return { icon: ring, first: 'Translating', second: dub.progress > 0 ? `${Math.round(dub.progress * 100)}%` : '', tone: '' };
    case 'ask':
      return { icon: <MessageSquareText className="w-4 h-4" />, first: 'Check the words', second: 'Waits for you', tone: 'look' };
    case 'queued':
      return { icon: dot, first: 'Voice is next', second: '', tone: 'idle' };
    case 'voicing':
      return { icon: ring, first: 'Voicing', second: dub.count ? `${dub.count[0]} of ${dub.count[1]} lines` : '', tone: '' };
    case 'fitting':
      return { icon: ring, first: 'Fitting', second: '', tone: '' };
    case 'checking':
      return { icon: ring, first: 'Checking', second: '', tone: '' };
    case 'writing':
      return { icon: ring, first: 'Writing files', second: '', tone: '' };
    case 'fail':
      return { icon: <CircleAlert className="w-[17px] h-[17px]" />, first: 'Stopped', second: dub.errorCode === 'batch_limit' ? 'Over your limit' : 'See why', tone: 'bad' };
    case 'skip':
      return { icon: dot, first: 'Left out', second: '', tone: 'idle' };
    default:
      return left > 0
        ? { icon: <Ear className="w-[17px] h-[17px]" />, first: `${left} to hear`, second: dub.fit === null ? '' : `${dub.fit}% in sync`, tone: 'look' }
        : { icon: <Check className="w-[17px] h-[17px]" />, first: 'Ready', second: dub.fit === null ? '' : `${dub.fit}% in sync`, tone: '' };
  }
};

const STEPS: { id: BatchDub['state']; label: string }[] = [
  { id: 'translating', label: 'Translate' },
  { id: 'voicing', label: 'Voice each line' },
  { id: 'fitting', label: 'Fit the lines' },
  { id: 'checking', label: 'Check' },
  { id: 'writing', label: 'Write the files' },
];

const OneDub: React.FC<{ batch: Batch; dub: BatchDub; voices: Voice[]; player: Player; onReadWords: (id: string) => void; onOpen: (dub: BatchDub) => void; opening: string | null }> = ({ batch, dub, voices, player, onReadWords, onOpen, opening }) => {
  const file = batch.files.find((f) => f.id === dub.fileId)!;
  const stopped = dub.state === 'fail';
  const reached = stopped ? (dub.failedAt === 'listening' ? 'wait' : dub.failedAt === 'queued' ? 'voicing' : dub.failedAt) : dub.state === 'queued' || dub.state === 'ask' ? 'voicing' : dub.state;
  const at = dub.state === 'done' ? STEPS.length : STEPS.findIndex((s) => s.id === reached);
  const running = STEPS.some((s) => s.id === dub.state);
  const left = flagsLeft(dub);
  const names = [...new Set(Object.values(dub.voices ?? {}))].map((id) => voices.find((v) => v.voice_id === id)?.name).filter(Boolean);
  const order = batch.orders.find((o) => o.id === file.order)!;
  const needed = Math.ceil((order.spent + dubCredits(file.duration, { retake: order.options.retake, factor: order.options.creditFactor })) / 1000) * 1000;
  const higher = Math.max(needed, Math.ceil(((order.options.limit ?? 0) * 1.25) / 1000) * 1000);
  return (
    <div className="bd-one">
      <h3>{file.name}</h3>
      <p className="bd-num">
        {[dub.language, clockText(file.duration), file.lines ? many(file.lines, 'line') : null, order.client && `from ${order.client}`].filter(Boolean).join(' · ')}
      </p>
      {names.length > 0 && <p className="bd-cut" title={names.join(', ')}>{names.join(', ')}</p>}
      <div className="bd-steps">
        {STEPS.map((step, i) => {
          const now = i === at;
          return (
            <div key={step.id} className={`bd-step ${i < at ? 'did' : now && (running || stopped) ? 'now' : ''}`}>
              {i < at ? (
                <span className="bd-ico ok"><Check className="w-4 h-4" /></span>
              ) : now && stopped ? (
                <span className="bd-ico bad"><CircleAlert className="w-4 h-4" /></span>
              ) : (
                <span className="bd-ico">{now && running ? <Ring share={dub.progress} /> : <i className="bd-dot" aria-hidden="true" />}</span>
              )}
              <span>{step.label}</span>
              <small className="bd-num">
                {step.id === 'voicing' && dub.count && (dub.state === 'voicing' || (stopped && now)) ? `${dub.count[0]} of ${dub.count[1]}` : step.id === 'fitting' && dub.fit !== null && dub.state === 'done' ? `${dub.fit}% in sync` : ''}
              </small>
            </div>
          );
        })}
      </div>
      <div className="bd-acts">
        {stopped &&
          (dub.errorCode === 'batch_limit' ? (
            <button type="button" className="xw-b main small" onClick={() => void raiseLimit(order.id, higher)}>Raise the limit to {n(higher)}</button>
          ) : (
            <button type="button" className="xw-b main small" onClick={() => void retryDub(dub.id)}>Try again</button>
          ))}
        {dub.state === 'ask' && (
          <>
            <button type="button" className="xw-b main small" onClick={() => void allowDubs([dub.id])}>Words are right</button>
            <button type="button" className="xw-b small" onClick={() => onReadWords(dub.id)}>Read them</button>
          </>
        )}
        {dub.state === 'done' && (
          <>
            <button type="button" className="xw-b small" disabled={opening !== null || Boolean(dub.busy)} onClick={() => onOpen(dub)}>
              <StableLabel at={opening === dub.id ? 1 : 0} className="gap-2">
                <>Open in Dhvani</>
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Opening
                </>
              </StableLabel>
            </button>
            <button type="button" className="xw-b small" onClick={() => void revealDub(dub.id)}>Show files</button>
          </>
        )}
        {!['done', 'skip'].includes(dub.state) && (
          <button type="button" className="xw-b plain small" style={{ marginLeft: 'auto' }} onClick={() => void skipDub(dub.id)}>Leave this one out</button>
        )}
      </div>
      {/* Under the buttons: these come by themselves, and must not put another button under the pointer */}
      {stopped && <p className="bd-warn" role="alert">{dub.error}</p>}
      {dub.state === 'ask' && <p className="bd-warn soft">The translation is ready. Voicing starts when you say the words are right.</p>}
      {dub.note && <p className="bd-warn soft">{dub.note}</p>}
      {left.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <Group title="Hear these">
            <div className="xw-box">{left.map((flag) => <LineToHear key={flag.key} dub={dub} flag={flag} player={player} />)}</div>
          </Group>
        </div>
      )}
    </div>
  );
};

/* ---------- Before the start ---------- */

const AddRow: React.FC<{ onBrowse: () => void }> = ({ onBrowse }) => {
  const [link, setLink] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const use = (value: string) => {
    if (addLink(value)) {
      setLink(null);
      setBad(false);
    } else setBad(Boolean(value.trim()));
  };
  return (
    <div className="bd-add">
      <button type="button" className="xw-b small" onClick={onBrowse}>
        <Plus className="w-3.5 h-3.5" />
        Add files
      </button>
      {link === null ? (
        <button type="button" className="xw-b plain small" onClick={() => setLink('')}>
          <LinkIcon className="w-3.5 h-3.5" />
          Paste a link
        </button>
      ) : (
        <>
          <input
            autoFocus
            type="text"
            value={link}
            placeholder="YouTube or Google Drive link"
            aria-label="YouTube or Google Drive link"
            aria-invalid={bad}
            spellCheck={false}
            className={`xw-field ${bad ? 'bad' : ''}`}
            onChange={(e) => {
              setLink(e.target.value);
              setBad(false);
            }}
            onPaste={(e) => {
              const text = e.clipboardData.getData('text');
              if (!addLink(text)) return;
              e.preventDefault();
              setLink(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') use(link);
              if (e.key === 'Escape') {
                e.stopPropagation();
                setLink(null);
              }
            }}
          />
          <button type="button" className="xw-b small" onClick={() => use(link)}>Add</button>
          {bad && <span className="xw-note" role="alert">That is not a YouTube or Drive link.</span>}
        </>
      )}
    </div>
  );
};

const Settings: React.FC<{ store: BatchStore; voices: Voice[]; limit: number; onPickVoice: (who: 'men' | 'women') => void; uploads: boolean }> = ({ store, voices, limit, onPickVoice, uploads }) => {
  const { setup } = store;
  const [typed, setTyped] = useState<string | null>(null);
  const voiceName = (id: string | null) => voices.find((v) => v.voice_id === id)?.name ?? (id ? 'From the library' : 'Pick a voice');
  return (
    <>
      <Group title="Voices">
        <div className="xw-box">
          <Row name="Sadhguru"><span className="value">Sadhguru’s voice</span></Row>
          <Row name="Everyone else">
            <Choice low label="Voices for everyone else" value={setup.pickVoices ? 'me' : 'auto'} onChange={(v) => changeSetup({ pickVoices: v === 'me' })} options={[{ value: 'auto', label: 'Dhvani picks' }, { value: 'me', label: 'I pick' }]} />
          </Row>
          {setup.pickVoices &&
            (['men', 'women'] as const).map((who) => (
              <Row key={who} name={who === 'men' ? 'Men' : 'Women'} title="For the one heard most in each file; others get voices of their own">
                <button type="button" className="bd-voice bd-cut" onClick={() => onPickVoice(who)}>{voiceName(setup[who])}</button>
              </Row>
            ))}
        </div>
      </Group>
      <Group title="While it works">
        <div className="xw-box">
          <Row name="Stop for my check">
            <Pick label="Stop for my check" menuWidth={190} value={setup.ask ? 'yes' : 'no'} onChange={(v) => changeSetup({ ask: v === 'yes' })} options={[{ value: 'no', label: 'Never' }, { value: 'yes', label: 'After translation' }]} />
          </Row>
          <Row name="Read bad lines again" hint="Same words, about 10% more credits">
            <Switch label="Read bad lines again" on={setup.retake} onChange={(retake) => changeSetup({ retake })} />
          </Row>
          <Row name="Credit limit">
            <input
              className="xw-field bd-num"
              style={{ width: 96, textAlign: 'right' }}
              inputMode="numeric"
              aria-label="Credit limit"
              value={typed ?? n(limit)}
              onChange={(e) => setTyped(e.target.value.replace(/[^\d,]/g, ''))}
              onFocus={(e) => e.target.select()}
              onBlur={() => {
                const value = Number((typed ?? '').replace(/\D/g, ''));
                if (typed !== null) changeSetup({ limit: value > 0 ? value : null });
                setTyped(null);
              }}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
          </Row>
        </div>
      </Group>
      <Group title="Files made">
        <div className="bd-kinds">
          {KINDS.map(({ id, label }) => {
            const on = setup.kinds.includes(id);
            return (
              <button key={id} type="button" aria-pressed={on} title={id === 'project' ? 'A small .dhvani file; opening it asks for the original' : undefined} onClick={() => changeSetup({ kinds: on ? setup.kinds.filter((k) => k !== id) : [...setup.kinds, id] })}>
                {label}
              </button>
            );
          })}
        </div>
        <p className="bd-note">{uploads ? 'Saved in Documents › DHVANI › Dub many.' : 'Saved in a DHVANI folder beside each file.'} Nothing is replaced.</p>
      </Group>
    </>
  );
};

const SetupGrid: React.FC<{ store: BatchStore; creditFactor: number; onBrowse: () => void }> = ({ store, creditFactor, onBrowse }) => {
  const { drafts, setup, off } = store;
  const [menu, setMenu] = useState<{ left: number; top: number } | null>(null);
  const rest = LANGUAGES.filter((l) => !setup.languages.includes(l));
  if (!drafts.length)
    return (
      <div className="bd-grid-box">
        <div className="bd-drop">
          <Upload className="w-7 h-7 text-slate-400" />
          <h3>Drop the videos or audio files here</h3>
          <p>Each is transcribed once, whatever the number of languages.</p>
          <AddRow onBrowse={onBrowse} />
        </div>
      </div>
    );
  const cols = setup.languages.length;
  return (
    <div className="bd-grid-box">
      <div className="bd-grid" style={{ minWidth: 216 + cols * 108 + 46, gridTemplateColumns: `minmax(216px, 1.4fr) repeat(${cols}, minmax(108px, 1fr)) 46px` }}>
        <div className="bd-gh corner">{many(drafts.length, 'file')}</div>
        {setup.languages.map((l) => (
          <div key={l} className="bd-gh">
            <span className="bd-cut">{l}</span>
            <button type="button" className="bd-off" aria-label={`Take ${l} away`} onClick={() => changeSetup({ languages: setup.languages.filter((x) => x !== l) })}>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
        <div className="bd-gh" style={{ padding: '0 8px' }}>
          <button
            type="button"
            className="xw-i"
            aria-label="Add a language"
            title="Add a language"
            aria-expanded={Boolean(menu)}
            disabled={!rest.length}
            onClick={(e) => {
              const at = e.currentTarget.getBoundingClientRect();
              setMenu(menu ? null : { left: Math.min(at.left, window.innerWidth - 170), top: Math.min(at.bottom + 6, window.innerHeight - rest.length * 30 - 20) });
            }}
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
        {drafts.map((d) => (
          <React.Fragment key={d.id}>
            <div className="bd-gf">
              <span className="bd-pic">{d.isVideo ? <Film className="w-4 h-4" /> : <Music className="w-4 h-4" />}</span>
              <div>
                <b className="bd-cut" title={d.name}>{d.name}</b>
                <small className={`bd-num bd-cut ${d.error ? 'bad' : ''}`} title={d.error ?? undefined}>
                  {d.error ?? (d.coming ? `${d.coming.what}${d.coming.share === null ? '…' : ` ${Math.round(d.coming.share * 100)}%`}` : clockText(d.duration))}
                </small>
              </div>
              <button type="button" className="bd-off" aria-label={`Take ${d.name} away`} onClick={() => dropDraft(d.id)}>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {setup.languages.map((l) => {
              const on = !off.includes(`${d.id}:${l}`) && !d.error;
              return (
                <div key={l} className="bd-gc">
                  <button type="button" role="checkbox" aria-checked={on} aria-label={`${d.name}, ${l}`} disabled={Boolean(d.error)} className={`bd-cell ${on ? '' : 'out'}`} onClick={() => togglePair(d.id, l)}>
                    <i className={`bd-tick ${on ? 'on' : ''}`} aria-hidden="true"><Check className="w-3 h-3" /></i>
                    <span className="bd-num" title={on ? 'Credits, about' : undefined}>{!on ? 'Not made' : d.duration > 0 ? about(dubCredits(d.duration, { retake: setup.retake, factor: creditFactor })) : '…'}</span>
                  </button>
                </div>
              );
            })}
            <div />
          </React.Fragment>
        ))}
        <AddRow onBrowse={onBrowse} />
      </div>
      {menu &&
        createPortal(
          <>
            <div style={{ position: 'fixed', inset: 0, zIndex: 64 }} onMouseDown={() => setMenu(null)} />
            <div className="bd-langs" data-batch-menu style={menu} onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), setMenu(null))}>
              {rest.map((l, i) => (
                <button
                  key={l}
                  type="button"
                  autoFocus={i === 0}
                  onClick={() => {
                    changeSetup({ languages: [...setup.languages, l] });
                    setMenu(null);
                  }}
                >
                  {l}
                </button>
              ))}
            </div>
          </>,
          document.body
        )}
    </div>
  );
};

/* ---------- While it works ---------- */

const WorkGrid: React.FC<{ batch: Batch; picked: string | null; onPick: (id: string | null) => void }> = ({ batch, picked, onPick }) => {
  const languages = [...new Set(batch.dubs.map((d) => d.language))];
  return (
    <div className="bd-grid-box">
      <div className="bd-grid" style={{ minWidth: 216 + languages.length * 112, gridTemplateColumns: `minmax(216px, 1.4fr) repeat(${languages.length}, minmax(112px, 1fr))` }}>
        <div className="bd-gh corner">{many(batch.files.length, 'file')}</div>
        {languages.map((l) => <div key={l} className="bd-gh"><span className="bd-cut">{l}</span></div>)}
        {batch.files.map((f) => (
          <React.Fragment key={f.id}>
            <div className="bd-gf">
              <span className="bd-pic">{f.isVideo ? <Film className="w-4 h-4" /> : <Music className="w-4 h-4" />}</span>
              <div>
                <b className="bd-cut" title={f.name}>{f.name}</b>
                <small className={`bd-num bd-cut ${f.state === 'fail' ? 'bad' : ''}`} title={f.error ?? undefined}>
                  {f.state === 'now'
                    ? `Transcribing${f.progress > 0 ? ` ${Math.round(f.progress * 100)}%` : '…'}`
                    : f.state === 'fail'
                      ? 'Could not be transcribed'
                      : [clockText(f.duration), f.lines ? many(f.lines, 'line') : null, f.speakers ? many(f.speakers, 'speaker') : null, batch.orders.find((o) => o.id === f.order)?.client].filter(Boolean).join(' · ')}
                </small>
              </div>
            </div>
            {languages.map((l) => {
              const dub = batch.dubs.find((d) => d.fileId === f.id && d.language === l);
              if (!dub) return <div key={l} className="bd-gc"><span className="bd-cell out">Not made</span></div>;
              const { icon, first, second, tone } = told(dub);
              return (
                <div key={l} className="bd-gc">
                  <button type="button" aria-pressed={picked === dub.id} aria-label={`${f.name}, ${l}: ${first} ${second}`} className={`bd-cell ${tone} ${picked === dub.id ? 'on' : ''}`} onClick={() => onPick(picked === dub.id ? null : dub.id)}>
                    <span className={`bd-ico ${tone === 'look' || tone === 'bad' ? tone : dub.state === 'done' ? 'ok' : ''}`}>{icon}</span>
                    <span className="words">
                      <span>{first}</span>
                      {second && <small className="bd-num">{second}</small>}
                    </span>
                  </button>
                </div>
              );
            })}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
};

const WordsPage: React.FC<{ batch: Batch; dub: BatchDub; onBack: () => void }> = ({ batch, dub, onBack }) => {
  const [words, setWords] = useState<BatchWords | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [going, setGoing] = useState(false);
  /** Lines typed in and not yet kept on the backend. */
  const typed = useRef<Record<string, string>>({});
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    let live = true;
    readWords(dub.id).then((w) => live && setWords(w), (err) => live && setProblem(err.message));
    return () => {
      live = false;
    };
  }, [dub.id]);
  const file = batch.files.find((f) => f.id === dub.fileId)!;
  /** Keeps what was typed, after any save before it. False when it could not be: then it is still held here. */
  const keep = () => {
    const next = saving.current.then(async () => {
      const lines = typed.current;
      if (!Object.keys(lines).length) return true;
      typed.current = {};
      try {
        setWords(await saveWords(dub.id, lines));
        setProblem(null);
        return true;
      } catch (err) {
        typed.current = { ...lines, ...typed.current };
        setProblem(err instanceof Error ? err.message : 'The words could not be saved.');
        return false;
      }
    });
    saving.current = next;
    return next;
  };
  const keepRef = useRef(keep);
  keepRef.current = keep;
  // Left by Back, the other page or the window's close: what was typed is kept all the same.
  useEffect(() => () => void keepRef.current(), []);
  return (
    <div className="bd-page">
      <div>
        <Group
          title={`${file.name} · ${dub.language}`}
          end={
            <>
              <button type="button" className="xw-b small" onClick={onBack}><ArrowLeft className="w-3.5 h-3.5" />Back</button>
              {dub.state === 'ask' && (
                <button
                  type="button"
                  className="xw-b main small"
                  disabled={going}
                  onClick={async () => {
                    // The voice starts only once every changed line is kept.
                    setGoing(true);
                    if (await keep()) {
                      await allowDubs([dub.id]);
                      onBack();
                    } else setGoing(false);
                  }}
                >
                  Words are right
                </button>
              )}
            </>
          }
        >
          {!words ? (
            problem ? <p className="bd-warn" role="alert">{problem}</p> : <p className="bd-note">Reading the words…</p>
          ) : (
            <div className="xw-box bd-words">
              {words.lines.map((l) => (
                <React.Fragment key={l.id}>
                  <small className="bd-num">{clockText(l.start)}</small>
                  <p>{l.source}</p>
                  <div><textarea rows={1} defaultValue={l.dub} readOnly={dub.state !== 'ask'} aria-label={`Line at ${clockText(l.start)}`} onChange={(e) => (typed.current[l.id] = e.target.value)} onBlur={() => void keep()} /></div>
                </React.Fragment>
              ))}
            </div>
          )}
          {/* A save that failed, held at the foot of the page: over the words it pushed them down under the typing */}
          {words && problem && <p className="bd-warn held" role="alert">{problem}</p>}
        </Group>
      </div>
    </div>
  );
};

const HearPage: React.FC<{ batch: Batch; player: Player }> = ({ batch, player }) => {
  const dubs = batch.dubs.filter((d) => flagsLeft(d).length > 0);
  if (!dubs.length)
    return (
      <div className="bd-empty">
        <Check className="w-7 h-7 text-emerald-400" />
        <b>{batch.over ? 'Nothing left to hear' : 'Nothing to hear yet'}</b>
        <p>{batch.over ? 'Every line Dhvani was not sure of is checked.' : 'Lines Dhvani is not sure of come here as each dub is ready.'}</p>
      </div>
    );
  return (
    <div className="bd-page">
      <div>
        {dubs.map((dub) => (
          <Group key={dub.id} title={batch.files.find((f) => f.id === dub.fileId)?.name ?? ''} end={dub.language}>
            <div className="xw-box">{flagsLeft(dub).map((flag) => <LineToHear key={flag.key} dub={dub} flag={flag} player={player} />)}</div>
          </Group>
        ))}
      </div>
    </div>
  );
};

/* ---------- The window ---------- */

const Body: React.FC<BatchDubWindowProps & { store: BatchStore }> = ({ store, voices, voicesLoading, mainVoice, modelId, creditFactor, creditsLeft, usedVoices, onOpenDub }) => {
  const { batch, setup, drafts, problem } = store;
  const [page, setPage] = useState<'dubs' | 'hear'>('dubs');
  const [picked, setPicked] = useState<string | null>(null);
  const [wordsFor, setWordsFor] = useState<string | null>(null);
  const [voiceFor, setVoiceFor] = useState<'men' | 'women' | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [over, setOver] = useState(false);
  const player = usePlayer();
  const frame = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    frame.current?.focus();
    return () => before?.focus?.();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Esc belongs to what is open over the window first: the voices, a list.
      if (e.key !== 'Escape' || e.defaultPrevented || voiceFor || document.querySelector('[role="listbox"], [data-batch-menu]')) return;
      closeBatchWindow();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [voiceFor]);

  const planned = useMemo(() => plannedDubs(store), [store]);
  const credits = planned.reduce((sum, p) => sum + dubCredits(p.draft.duration, { retake: setup.retake, factor: creditFactor }), 0);
  const limit = setup.limit ?? usualLimit(credits);
  const coming = planned.some((p) => p.draft.coming);
  const most = creditsLeft === null ? limit : Math.min(limit, creditsLeft);
  const tooMuch = credits > most;
  const summary = batch && batchSummary(batch);
  const dub = batch?.dubs.find((d) => d.id === picked) ?? null;
  const reading = batch?.dubs.find((d) => d.id === wordsFor) ?? null;
  const uploads = typeof (window as unknown as { dhvaniFiles?: { pathOf?: unknown } }).dhvaniFiles?.pathOf !== 'function';

  const start = async () => {
    setStarting(true);
    setPicked(null);
    setPage('dubs');
    const used = Object.fromEntries(setup.languages.map((l) => [l, usedVoices(l)]));
    await startBatch({ mainVoice, modelId, creditFactor, limit: most, used });
    setStarting(false);
  };
  const open = async (d: BatchDub) => {
    setOpening(d.id);
    await onOpenDub(d);
    setOpening(null);
  };

  return createPortal(
    <div className="xw bd-veil" onMouseDown={(e) => e.target === e.currentTarget && closeBatchWindow()}>
      <PageScrollLock />
      <section
        ref={frame}
        role="dialog"
        aria-modal="true"
        aria-label="Dub many"
        tabIndex={-1}
        className={`bd-win ${over ? 'bd-over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!batch) setOver(true);
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOver(false);
          if (!batch) addFiles([...e.dataTransfer.files]);
        }}
      >
        <header className="bd-head">
          <div>
            <h2>Dub many</h2>
            <p className="bd-num">{batch ? `${many(batch.files.length, 'file')} · ${many(new Set(batch.dubs.map((d) => d.language)).size, 'language')}` : `${many(drafts.length, 'file')} · ${many(setup.languages.length, 'language')}`}</p>
          </div>
          {batch && summary ? (
            <div role="group" aria-label="Pages" className="xw-seg">
              {(['dubs', 'hear'] as const).map((p) => (
                <button key={p} type="button" aria-pressed={page === p} style={page === p ? { background: '#43464e' } : undefined} onClick={() => { setPage(p); setWordsFor(null); }}>
                  {p === 'dubs' ? 'Dubs' : 'To hear'}
                  {p === 'hear' && <span className="bd-count bd-num" style={summary.toHear > 0 ? undefined : { visibility: 'hidden' }}>{summary.toHear}</span>}
                </button>
              ))}
            </div>
          ) : (
            <span />
          )}
          <button type="button" className="xw-x" aria-label="Close" onClick={closeBatchWindow}><X className="w-[17px] h-[17px]" /></button>
        </header>

        {!store.known ? (
          <div className="bd-empty"><Loader2 className="w-6 h-6 animate-spin" /></div>
        ) : !batch ? (
          <div className="bd-main">
            <SetupGrid store={store} creditFactor={creditFactor} onBrowse={() => input.current?.click()} />
            <aside className="bd-side"><Settings store={store} voices={voices} limit={limit} uploads={uploads} onPickVoice={setVoiceFor} /></aside>
          </div>
        ) : reading ? (
          <WordsPage key={reading.id} batch={batch} dub={reading} onBack={() => setWordsFor(null)} />
        ) : page === 'hear' ? (
          <HearPage batch={batch} player={player} />
        ) : (
          <div className="bd-main">
            <WorkGrid batch={batch} picked={picked} onPick={setPicked} />
            <aside className="bd-side">
              {dub ? (
                <OneDub batch={batch} dub={dub} voices={voices} player={player} onReadWords={setWordsFor} onOpen={(d) => void open(d)} opening={opening} />
              ) : (
                <Group title="Now">
                  <div className="xw-box">
                    {([['Ready', summary!.ready], ['Being voiced', summary!.voicing], ['Being translated', summary!.translating], ['Finishing', summary!.finishing], ['Waiting', summary!.waiting], ['Waiting for your check', summary!.asking], ['Stopped', summary!.failed]] as const)
                      .filter(([name, count]) => count > 0 || name === 'Ready')
                      .map(([name, count]) => <Row key={name} name={name}><span className="value bd-num">{count}</span></Row>)}
                  </div>
                  <p className="bd-note">Click a dub to see its steps, hear its lines or leave it out.</p>
                </Group>
              )}
            </aside>
          </div>
        )}

        <footer className="bd-foot">
          {batch && summary ? (
            <>
              <span className="done"><i style={{ width: `${summary.share * 100}%` }} /></span>
              <p className={`say bd-num ${problem ? 'bad' : ''}`} role={problem ? 'alert' : undefined}>
                {problem ?? (
                  <>
                    <b>{summary.ready} of {summary.total} ready</b>
                    {batch.over ? '' : batch.paused ? ' · paused' : ` · about ${minutesText(summary.minutesLeft)} left`}
                    {` · about ${about(batch.spent)} credits used`}
                    {summary.failed > 0 && ` · ${summary.failed} stopped`}
                  </>
                )}
              </p>
              {problem && <button type="button" className="xw-b plain" onClick={clearBatchProblem}>OK</button>}
              {leaving ? (
                <>
                  <span className="xw-quiet">{batch.over ? `${many(summary.toHear, 'line')} not heard yet. The files stay.` : 'Stop all? The files made stay.'}</span>
                  <button type="button" className="xw-b" onClick={() => setLeaving(false)}>{batch.over ? 'Back' : 'Keep going'}</button>
                  <button type="button" className="xw-b main" onClick={() => { setLeaving(false); void clearBatch(); }}>{batch.over ? 'Leave them' : 'Stop all'}</button>
                </>
              ) : batch.over ? (
                <>
                  <button type="button" className="xw-b" onClick={() => (summary.toHear > 0 ? setLeaving(true) : void clearBatch())} title="These files stay where they are">Dub more</button>
                  {summary.toHear > 0 && page !== 'hear' && <button type="button" className="xw-b main" onClick={() => setPage('hear')}>Hear {many(summary.toHear, 'line')}</button>}
                </>
              ) : (
                <>
                  {summary.asking > 1 && <button type="button" className="xw-b" onClick={() => void allowDubs()}>All {summary.asking} are right</button>}
                  <button type="button" className="xw-b plain" onClick={() => setLeaving(true)}>Stop all</button>
                  <button type="button" className="xw-b" onClick={() => void (batch.paused ? resumeBatch() : pauseBatch())}>{batch.paused ? 'Carry on' : 'Pause'}</button>
                  <button type="button" className="xw-b" onClick={closeBatchWindow}>Work in the background</button>
                </>
              )}
            </>
          ) : (
            <>
              <p className={`say bd-num ${problem || (tooMuch && planned.length) ? 'bad' : ''}`} role={problem ? 'alert' : undefined}>
                {problem ??
                  (!planned.length ? (
                    drafts.length ? 'Pick at least one file and one language.' : 'Add the files to dub.'
                  ) : tooMuch ? (
                    <>About <b>{about(credits)}</b> credits, over {creditsLeft !== null && creditsLeft < limit ? 'what is left' : 'your limit'} of {n(most)}.</>
                  ) : (
                    <>
                      <b>{many(planned.length, 'dub')}</b> · about <b>{about(credits)}</b>{creditsLeft !== null && ` of ${n(creditsLeft)}`} credits · about <b>{minutesText(planned.reduce((sum, p) => sum + dubMinutes(p.draft.duration), 0) / 2)}</b>
                    </>
                  ))}
              </p>
              <button type="button" className="xw-b main" disabled={!store.known || !planned.length || tooMuch || coming || starting || !setup.kinds.length} title={!setup.kinds.length ? 'Pick at least one kind of file' : coming ? 'Some files are still on their way' : undefined} onClick={() => void start()}>
                {starting && <Loader2 className="w-4 h-4 animate-spin" />}
                {planned.length ? `Start ${many(planned.length, 'dub')}` : 'Start'}
              </button>
            </>
          )}
        </footer>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept="audio/*,video/*,.mkv,.m4a,.mov,.flac,.opus"
          onChange={(e) => {
            addFiles([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
      </section>
      <CastWindow
        open={voiceFor !== null}
        title="Voices for Dub many"
        onClose={() => setVoiceFor(null)}
        startWith={voiceFor === 'women' ? 'Women' : 'Men'}
        speakers={(['men', 'women'] as const).map((who) => ({ name: who === 'men' ? 'Men' : 'Women', label: who === 'men' ? 'Men' : 'Women', color: who === 'men' ? '#7dd3fc' : '#f0abfc', share: null, who: '', gender: who === 'men' ? 'man' : 'woman', voiceId: setup[who] }))}
        onPick={(who, voiceId) => changeSetup(who === 'Women' ? { women: voiceId } : { men: voiceId })}
        voices={voices}
        loading={voicesLoading}
        dubLanguage={setup.languages[0] ?? 'Hindi'}
        engine="elevenlabs"
      />
    </div>,
    document.body
  );
};

export const BatchDubWindow: React.FC<BatchDubWindowProps> = (props) => {
  const store = useBatchStore();
  useEffect(followBatch, []);
  // Finished dubs get their project file from here, window open or not.
  const missing = store.batch?.dubs.some((d) => d.needsProject);
  useEffect(() => {
    if (missing) void makeProjectFiles();
  }, [missing]);
  return store.open ? <Body {...props} store={store} /> : null;
};

/** In the header while there is a batch and its window is closed. */
export const BatchDubChip: React.FC = () => {
  const { batch, open } = useBatchStore();
  if (!batch || open) return null;
  const { ready, total, share, asking, failed } = batchSummary(batch);
  const said = batch.over ? `${many(ready, 'dub')} ready` : asking ? `Check ${many(asking, 'translation')}` : `${batch.paused ? 'Paused' : 'Dubbing'} · ${ready} of ${total}`;
  // Always as wide, whatever it says: its words, on hover, moved the header's buttons and tabs with every step.
  return (
    <button type="button" className="bd-chip bd-num" title={`Dub many: ${said}. Click to open`} aria-label={`Dub many: ${said}`} onClick={openBatchWindow}>
      {batch.over ? failed ? <CircleAlert className="w-4 h-4 text-rose-300" /> : <Check className="w-4 h-4 text-emerald-400" /> : <Ring share={share} />}
      {!batch.over && asking > 0 && <span className="bd-chip-count" aria-hidden="true">{asking}</span>}
    </button>
  );
};

/** On the first page, under the drop area. */
export const BatchDubStrip: React.FC = () => (
  <section aria-label="Dub many" className="bd-strip">
    <span className="w-10 h-10 shrink-0 rounded-xl bg-slate-950/60 border border-edge text-slate-400 flex items-center justify-center">
      <Copy className="w-[18px] h-[18px]" />
    </span>
    <span className="flex-1 min-w-0 text-[13px] text-slate-300 truncate">Several files or several languages?</span>
    <button type="button" onClick={openBatchWindow} className="h-9 px-3.5 rounded-lg border border-edge bg-slate-950/70 hover:bg-slate-800 text-[13px] font-medium text-slate-200 transition-colors cursor-default">
      Dub many
    </button>
  </section>
);

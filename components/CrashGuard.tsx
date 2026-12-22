import React from 'react';
import { TriangleAlert } from 'lucide-react';

/*
 * A part of the app that throws while drawing would take the whole window
 * down with it: React clears everything, and only a blank page is left. Each
 * part inside a CrashGuard stops alone instead. The rest of the app, the
 * project and its saving go on, and the part can be opened again.
 */

interface Props {
  /** What stopped, as the user knows it: "The Library", "Video edit". */
  name: string;
  /** panel: a side panel or strip; page: most of the window. */
  size?: 'panel' | 'page';
  /** Its size and place, when it does not fill its room. */
  className?: string;
  /** Another page in the same place: it is tried afresh. */
  resetKey?: string;
  /** A second way out beside "Open it again". */
  action?: { label: string; run: () => void };
  children?: React.ReactNode;
}
interface State {
  error: Error | null;
  where: string;
  copied: boolean;
}

export class CrashGuard extends React.Component<Props, State> {
  declare props: Props;
  state: State = { error: null, where: '', copied: false };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error instanceof Error ? error : new Error(String(error)), copied: false };
  }

  componentDidCatch(error: unknown, info: { componentStack?: string | null }) {
    console.error(`${this.props.name} stopped:`, error);
    this.setState({ where: info.componentStack ?? '' });
  }

  componentDidUpdate(before: Props) {
    if (this.state.error && before.resetKey !== this.props.resetKey) this.again();
  }

  again = () => this.setState({ error: null, where: '', copied: false });

  copy = () => {
    const { error, where } = this.state;
    const text = `${this.props.name} stopped\n${error?.stack || error?.message || ''}\n${where.trim()}`;
    navigator.clipboard?.writeText(text).then(
      () => this.setState({ copied: true }),
      () => undefined
    );
  };

  render() {
    const { name, size = 'panel', action, className, children } = this.props;
    if (!this.state.error) return children;
    return (
      <div role="alert" className={`min-w-0 min-h-0 flex flex-col items-center justify-center gap-2.5 text-center bg-slate-900 ${size === 'page' ? 'p-8' : 'p-4'} ${className ?? (size === 'page' ? 'flex-1 min-h-[60vh]' : 'flex-1')}`}>
        <TriangleAlert className="w-6 h-6 text-amber-300" />
        <p className="text-[12px] font-semibold text-slate-100">{name} stopped working</p>
        <p className="max-w-[320px] text-[12px] text-slate-400">Your project is kept. {size === 'page' ? 'Open it again to carry on.' : 'The rest of the app still works.'}</p>
        <div className="flex flex-wrap justify-center gap-1.5 pt-1">
          <button type="button" onClick={this.again} className="h-8 px-3 rounded-md bg-indigo-500 hover:bg-indigo-400 text-[12px] font-semibold text-white cursor-default">
            Open it again
          </button>
          {action && (
            <button type="button" onClick={action.run} className="h-8 px-3 rounded-md bg-slate-800 hover:bg-slate-700 text-[12px] text-slate-100 cursor-default">
              {action.label}
            </button>
          )}
          <button type="button" onClick={this.copy} className="h-8 px-3 rounded-md text-[12px] text-slate-300 hover:text-white hover:bg-white/5 cursor-default">
            {this.state.copied ? 'Copied' : 'Copy the details'}
          </button>
        </div>
      </div>
    );
  }
}

import React, { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';

export function useDetachedPanel(name: string) {
  const [win, set] = useState<Window | null>(null);
  useEffect(() => {
    if (!win) return;
    const dock = () => set(null);
    win.addEventListener('pagehide', dock);
    return () => {
      win.removeEventListener('pagehide', dock);
      if (!win.closed) win.close();
    };
  }, [win]);
  function toggle() {
    if (win) {
      set(null);
      return;
    }
    const w = window.open('about:blank', 'dhvani-review-video-panel-' + name, 'popup,width=420,height=760');
    if (!w) return;
    w.document.title = 'Dhvani · ' + name;
    w.document.head.replaceChildren(...Array.from(document.querySelectorAll('style,link[rel="stylesheet"]'), (n) => n.cloneNode(true)));
    w.document.body.className = document.body.className;
    w.document.body.style.cssText = 'margin:0;background:#141518;color:#eee';
    set(w);
  }
  return {
    detached: !!win,
    toggle,
    render: (panel: React.ReactNode) =>
      !win
        ? panel
        : createPortal(
            <div className="ve-pro vs-studio flex flex-col h-screen">
              <div
                className="flex justify-between items-center p-2 bg-slate-900 text-xs"
                style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
              >
                {name}
                <button style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties} onClick={toggle}>
                  Dock ↙
                </button>
              </div>
              {panel}
            </div>,
            win.document.body,
          ),
  };
}

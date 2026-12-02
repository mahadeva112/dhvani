export function FastTranslationPreview({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <div className="w-full rounded-lg border border-edge bg-slate-950/40 px-3 py-2">
      <div className="text-[11px] text-slate-400">Latest translated batch</div>
      <p dir="auto" className="mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap break-words text-[13px] leading-relaxed text-slate-100">
        {text}
      </p>
    </div>
  );
}

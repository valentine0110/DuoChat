export default function Toast({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed left-1/2 -translate-x-1/2 bottom-[max(6rem,calc(env(safe-area-inset-bottom)+5rem))] z-[60] max-w-[90vw] px-3.5 py-2 rounded-full bg-slate-800 border border-slate-700 text-xs font-medium shadow-lg animate-pop text-center"
    >
      {message}
    </div>
  );
}

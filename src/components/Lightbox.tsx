import { useEffect } from 'react';
import { Download, X } from 'lucide-react';

interface Props {
  url: string;
  /** Shown for view-once photos, which disappear for good when closed. */
  note?: string;
  onClose: () => void;
}

export default function Lightbox({ url, note, onClose }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/92 backdrop-blur-sm flex flex-col items-center justify-center p-4 cursor-zoom-out"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Photo"
    >
      <div
        className="absolute top-[max(1rem,env(safe-area-inset-top))] right-4 flex items-center gap-2"
        onClick={(e) => e.stopPropagation()}
      >
        {!note && (
          <a
            href={url}
            download
            target="_blank"
            rel="noreferrer"
            aria-label="Download image"
            title="Download"
            className="p-2.5 rounded-full bg-slate-800/90 hover:bg-slate-700 text-white border border-white/15 transition"
          >
            <Download className="w-5 h-5" />
          </a>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close photo"
          className="p-2.5 rounded-full bg-slate-800/90 hover:bg-slate-700 text-white border border-white/15 transition"
        >
          <X className="w-5 h-5" />
        </button>
      </div>
      <img
        src={url}
        alt="Full size"
        onClick={(e) => e.stopPropagation()}
        className="max-w-full max-h-[85vh] rounded-xl object-contain cursor-default shadow-2xl"
      />
      {note && <p className="mt-3 text-xs text-slate-200">{note}</p>}
    </div>
  );
}

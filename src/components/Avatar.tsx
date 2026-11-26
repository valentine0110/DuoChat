const PALETTE = [
  'bg-rose-500',
  'bg-orange-500',
  'bg-amber-500',
  'bg-emerald-500',
  'bg-teal-500',
  'bg-sky-500',
  'bg-violet-500',
  'bg-pink-500',
];

const colorFor = (name: string) => {
  let hash = 0;
  for (const ch of name.toLowerCase()) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[hash % PALETTE.length];
};

interface Props {
  name: string;
  url?: string | null;
  size?: 'sm' | 'md' | 'lg';
  /** Shows a green dot when true, nothing when undefined. */
  online?: boolean;
}

const SIZES = { sm: 'w-8 h-8 text-xs', md: 'w-10 h-10 text-sm', lg: 'w-12 h-12 text-base' };

export default function Avatar({ name, url, size = 'md', online }: Props) {
  return (
    <div className="relative shrink-0">
      <div className={`${SIZES[size]} ${colorFor(name)} overflow-hidden rounded-full flex items-center justify-center font-semibold text-white uppercase select-none shadow-sm shadow-black/30 ring-1 ring-white/20`} aria-hidden="true">
        {url ? <img src={url} alt="" className="w-full h-full object-cover" /> : name.charAt(0) || '?'}
      </div>
      {online !== undefined && (
        <span
          className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-slate-900 ${
            online ? 'bg-emerald-400' : 'bg-slate-600'
          }`}
        />
      )}
    </div>
  );
}

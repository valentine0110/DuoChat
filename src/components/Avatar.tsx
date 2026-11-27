const PALETTE = [
  'bg-rose-600',
  'bg-orange-600',
  'bg-amber-600',
  'bg-emerald-600',
  'bg-teal-600',
  'bg-sky-600',
  'bg-violet-600',
  'bg-pink-600',
];

const colorFor = (name: string) => {
  let hash = 0;
  for (const ch of name.toLowerCase()) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[hash % PALETTE.length];
};

interface Props {
  name: string;
  url?: string | null;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /** Shows a green dot when true, grey when false, nothing when undefined. */
  online?: boolean;
}

const SIZES = {
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
  xl: 'w-20 h-20 text-2xl',
};

const DOT_SIZES = {
  sm: 'w-2.5 h-2.5',
  md: 'w-3 h-3',
  lg: 'w-3.5 h-3.5',
  xl: 'w-4 h-4',
};

export default function Avatar({ name, url, size = 'md', online }: Props) {
  return (
    <div className="relative shrink-0">
      <div
        className={`${SIZES[size]} ${colorFor(name)} overflow-hidden rounded-full flex items-center justify-center font-semibold text-white uppercase select-none shadow-sm ring-2 ring-surface`}
        aria-hidden="true"
      >
        {url ? <img src={url} alt="" className="w-full h-full object-cover" /> : name.charAt(0) || '?'}
      </div>
      {online !== undefined && (
        <span
          className={`absolute -bottom-0.5 -right-0.5 ${DOT_SIZES[size]} rounded-full border-2 border-surface ${
            online ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-600'
          }`}
        />
      )}
    </div>
  );
}

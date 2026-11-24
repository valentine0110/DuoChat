import { useState } from 'react';

// Any Unicode emoji can be pasted or entered below; the grid is a quick picker for the usual reactions.
const EMOJIS = [
  '😀','😃','😄','😁','😆','🥹','😂','🤣','😊','😍','🥰','😘','😎','🤩','🥳','😢','😭','😤','😡','🤯','😮','😱','🤔','🙄','😴','🤗','🫡','🤝','👏','🙌','👍','👎','👋','🙏','💪','❤️','🧡','💛','💚','💙','💜','🖤','🤍','💔','❤️‍🔥','💕','💯','✨','⭐','🌟','🔥','🎉','🎊','🎈','🎁','🥳','🍕','🍔','🍟','🍪','☕','🍻','⚽','🏀','🎮','🎵','🎶','🚀','✈️','🏆','✅','❌','❗','❓','💬','👀','🙈','💀','🤞','💅','🫶','🫠','🥲','😅','🤤','😈','🤓','🤠','😇','🤦','🤷','🙋','🧠','🧡','🌈','☀️','🌙','🌸','🐶','🐱','🦄','🍀','🎯','💤'
];

export default function EmojiPicker({ onSelect }: { onSelect: (emoji: string) => void }) {
  const [custom, setCustom] = useState('');
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (custom.trim()) onSelect(custom.trim());
  };
  return (
    <div className="w-72 p-2 rounded-2xl bg-slate-800 border border-slate-700 shadow-2xl">
      <div className="grid grid-cols-10 gap-0.5 max-h-48 overflow-y-auto pr-1" aria-label="Emoji reactions">
        {EMOJIS.map((emoji, index) => <button key={`${emoji}-${index}`} type="button" onClick={() => onSelect(emoji)} className="w-6 h-7 text-base rounded hover:bg-slate-700 hover:scale-125 transition-transform" aria-label={`React ${emoji}`}>{emoji}</button>)}
      </div>
      <form onSubmit={submit} className="mt-2 flex gap-1.5">
        <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Use any emoji…" aria-label="Custom emoji reaction" className="min-w-0 flex-1 px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-xs focus:outline-none focus:ring-1 focus:ring-accent-400" />
        <button type="submit" disabled={!custom.trim()} className="px-2 py-1 rounded-lg bg-accent-600 disabled:opacity-40 text-xs text-white">Add</button>
      </form>
    </div>
  );
}

type AvatarSize = 'sm' | 'md' | 'lg';
type AvatarTone = 'brand' | 'glass';

const SIZE: Record<AvatarSize, string> = {
  sm: 'h-8 w-8 text-[11px]',
  md: 'h-11 w-11 text-[13px]',
  lg: 'h-[4.5rem] w-[4.5rem] text-[22px]',
};

function initials(first?: string | null, last?: string | null) {
  const a = (first || '').trim().charAt(0);
  const b = (last || '').trim().charAt(0);
  const value = `${a}${b}`.toUpperCase();
  return value || '?';
}

function shift(hex: string, amount: number) {
  const h = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return hex;
  const channel = (start: number) =>
    Math.max(0, Math.min(255, parseInt(h.slice(start, start + 2), 16) + amount))
      .toString(16)
      .padStart(2, '0');
  return `#${channel(0)}${channel(2)}${channel(4)}`;
}

export function UserAvatar({
  firstName,
  lastName,
  size = 'sm',
  color = '#4f46e5',
  tone = 'brand',
}: {
  firstName?: string | null;
  lastName?: string | null;
  size?: AvatarSize;
  color?: string;
  tone?: AvatarTone;
}) {
  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-medium tracking-[0.04em] text-white ${SIZE[size]} ${
        tone === 'glass'
          ? 'bg-white/15 ring-1 ring-inset ring-white/35'
          : 'ring-[3px] ring-white shadow-[0_8px_16px_-10px_rgba(15,23,42,0.55)]'
      }`}
      style={
        tone === 'brand'
          ? { backgroundImage: `linear-gradient(160deg, ${shift(color, 36)} 0%, ${color} 58%, ${shift(color, -32)} 100%)` }
          : undefined
      }
    >
      {initials(firstName, lastName)}
    </span>
  );
}

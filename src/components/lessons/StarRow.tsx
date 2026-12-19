import { Star } from 'lucide-react';

// Three stars, filled up to `n`.
export const LevelStars = ({ n, size = 14 }: { n: number; size?: number }) => (
  <span className="ls-stars" aria-label={`${n} of 3 stars`}>
    {[1, 2, 3].map((i) => (
      <Star key={i} size={size} className={i > n ? 'off' : ''} fill={i <= n ? 'currentColor' : 'none'} />
    ))}
  </span>
);

export const BigStars = ({ n }: { n: number }) => (
  <div className="ls-big-stars" aria-label={`${n} of 3 stars`}>
    {[1, 2, 3].map((i) => (
      <Star key={i} className={`${i > n ? 'off' : 'pop'}`} fill={i <= n ? 'currentColor' : 'none'} style={{ animationDelay: `${i * 0.18}s` }} />
    ))}
  </div>
);

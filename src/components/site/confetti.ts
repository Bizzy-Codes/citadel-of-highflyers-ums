// Decorative confetti for the public website.
/** Burst of confetti at a screen position. Purely decorative. */
const CONFETTI_COLOURS = ['#FFC93C', '#FF6B6B', '#4CC9F0', '#3DDC97', '#FF8AD8', '#A855F7'];

export function burstConfetti(x: number, y: number, count = 26) {
  if (typeof window === 'undefined') return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  for (let i = 0; i < count; i++) {
    const el = document.createElement('i');
    const size = 6 + Math.random() * 8;
    const ang = Math.random() * Math.PI * 2;
    const dist = 70 + Math.random() * 150;
    el.style.cssText =
      `position:fixed;left:${x}px;top:${y}px;width:${size}px;height:${size * (Math.random() > 0.5 ? 1 : 0.5)}px;` +
      `background:${CONFETTI_COLOURS[i % CONFETTI_COLOURS.length]};border-radius:${Math.random() > 0.5 ? '50%' : '2px'};` +
      'pointer-events:none;z-index:9999;will-change:transform,opacity';
    document.body.appendChild(el);
    const dx = Math.cos(ang) * dist;
    const dy = Math.sin(ang) * dist - 60;
    const anim = el.animate(
      [
        { transform: 'translate(0,0) rotate(0deg)', opacity: 1 },
        { transform: `translate(${dx}px, ${dy}px) rotate(${Math.random() * 540}deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${dx * 1.15}px, ${dy + 140}px) rotate(${Math.random() * 720}deg)`, opacity: 0 },
      ],
      { duration: 900 + Math.random() * 500, easing: 'cubic-bezier(.2,.7,.3,1)' },
    );
    anim.onfinish = () => el.remove();
  }
}

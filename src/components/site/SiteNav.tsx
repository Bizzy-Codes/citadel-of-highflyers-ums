import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LogIn, Menu, Moon, Sun, X } from 'lucide-react';
import { motion, useScroll, useSpring } from 'framer-motion';
import { useTheme } from '../../context/ThemeContext';

const LINKS: Array<{ to: string; label: string; hash?: boolean }> = [
  { to: '/', label: 'Home' },
  { to: '/founders', label: 'Founders' },
  { to: '/admissions', label: 'Admissions' },
  { to: '/gallery', label: 'Gallery' },
  { to: '/#contact-section', label: 'Contact', hash: true },
];

/** Floating pill nav for the public website. Slides away while scrolling down. */
const SiteNav = () => {
  const { theme, toggleTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 24 });

  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 24);
      if (Math.abs(y - last) < 8) return;
      setHidden(y > last && y > 160);
      last = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const close = () => setOpen(false);

  return (
    <>
      <motion.div className="cx-progress" style={{ scaleX: progress }} aria-hidden="true" />
      <header className={`cx-nav ${hidden && !open ? 'cx-nav--hidden' : ''} ${scrolled ? 'cx-nav--solid' : ''}`}>
        <Link to="/" className="cx-brand" onClick={close}>
          <img src="/logo.jpg" alt="" className="cx-brand-logo" />
          <span className="cx-brand-text">
            <strong>Citadel of Highflyers</strong>
            <small>Int'l Academy</small>
          </span>
        </Link>

        <nav className={`cx-links ${open ? 'is-open' : ''}`} aria-label="Main">
          {LINKS.map((l) =>
            l.hash ? (
              <a key={l.label} href={l.to} onClick={close}>
                {l.label}
              </a>
            ) : (
              <Link key={l.label} to={l.to} onClick={close}>
                {l.label}
              </Link>
            ),
          )}
        </nav>

        <div className="cx-nav-actions">
          <button
            type="button"
            className="cx-icon-btn"
            onClick={toggleTheme}
            aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
          >
            {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
          </button>
          <Link to="/login" className="cx-pill cx-pill--ghost">
            <LogIn size={16} /> <span>Portal Login</span>
          </Link>
          <button
            type="button"
            className="cx-icon-btn cx-burger"
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </header>
    </>
  );
};

export default SiteNav;

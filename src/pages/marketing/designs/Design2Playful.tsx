import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Calculator,
  CheckCircle,
  ChevronUp,
  Cloud,
  Compass,
  Eye,
  GraduationCap,
  Heart,
  MessageCircle,
  Palette,
  Pencil,
  Rocket,
  Smile,
  Sparkles,
  Star,
  Users,
  Video,
} from 'lucide-react';
import {
  motion,
  useInView,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from 'framer-motion';
import PhotoSlot from '../../../components/common/PhotoSlot';
import SiteNav from '../../../components/site/SiteNav';
import SiteFooter, { WHATSAPP_LINK } from '../../../components/site/SiteFooter';
import { DriftShape, ScrubIn, SplitWords, Tilt } from '../../../components/site/motion';
import { burstConfetti } from '../../../components/site/confetti';
import { GALLERY_PHOTOS } from '../../../data/galleryPhotos';
// Kept on purpose: other public pages and the login screen still use the
// classes these files define, so removing the imports would restyle them.
import '../Home.css';
import '../Gallery.css';
import '../../../components/site/site.css';

// The channel itself. sub_confirmation=1 opens it with the subscribe
// prompt already up, rather than sending people to a single video.
const YOUTUBE_CHANNEL_URL = 'https://www.youtube.com/@citadelofhighflyersintlaca7994?sub_confirmation=1';

// Recent uploads, played as a silent looping showreel. YouTube can't embed
// "a channel" directly, so this is a playlist built from video IDs.
// Muted is mandatory: browsers block autoplay with sound.
const CHANNEL_VIDEO_IDS = ['2aODtjJmPGA', '7nHeVsAcVrE', 'WN9AFWET2BQ'];
const CHANNEL_PREVIEW_EMBED =
  `https://www.youtube.com/embed/${CHANNEL_VIDEO_IDS[0]}` +
  `?playlist=${CHANNEL_VIDEO_IDS.join(',')}` +
  '&autoplay=1&mute=1&loop=1&controls=1&modestbranding=1&rel=0&playsinline=1';

const MARQUEE_WORDS = [
  'Godly Character',
  'Future Generals',
  'Small Classes',
  'High Academic Standard',
  'Bold & Confident',
  'Every Child a Star',
];

const STAGES = [
  { tag: 'Stage 1', title: 'Daycare', text: 'Little explorers, big cuddles. A safe, warm place full of play and song.', icon: Heart, tone: 'coral' },
  { tag: 'Stage 2', title: 'Nursery', text: 'Letters, numbers, shapes and colours -- learning that feels like playtime.', icon: Palette, tone: 'sun' },
  { tag: 'Stage 3', title: 'Grade 1 & 2', text: 'Reading, writing and counting with growing confidence and clear diction.', icon: BookOpen, tone: 'sky' },
  { tag: 'Stage 4', title: 'Grade 3 & 4', text: 'Curious minds meet STEM and digital skills, one fun project at a time.', icon: Calculator, tone: 'mint' },
  { tag: 'Stage 5', title: 'Grade 5', text: 'Bold, independent and ready to lead. Future generals, fully fledged.', icon: GraduationCap, tone: 'grape' },
] as const;

const TRUST = [
  'Godly / Moral Standard',
  'Minimum Number of Pupils in Class',
  'High Academic Standard',
  'Practical Usage of Diction',
  'Boldness, Confidence & Independence in Each Child',
  'Every Child to Be a Star',
];

/* Five-point star, drawn once and reused everywhere as a decoration. */
const StarShape = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path d="M12 1.6l3 6.6 7.2.8-5.4 4.8 1.6 7.1L12 17.2l-6.4 3.7 1.6-7.1L1.8 9l7.2-.8z" />
  </svg>
);

const Squiggle = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 120 24" className={className} aria-hidden="true" fill="none" strokeWidth="5" strokeLinecap="round">
    <path d="M4 14c10-14 20 14 30 0s20 14 30 0 20 14 30 0 14 6 22-2" />
  </svg>
);

/* ------------------------------------------------------------------ */
/* HERO                                                                */
/* ------------------------------------------------------------------ */
const Hero = () => {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end start'] });
  const mx = useSpring(useMotionValue(0), { stiffness: 60, damping: 18 });
  const my = useSpring(useMotionValue(0), { stiffness: 60, damping: 18 });
  const [stars, setStars] = useState(0);

  const onMove = (e: ReactPointerEvent<HTMLElement>) => {
    if (reduce || e.pointerType === 'touch') return;
    const b = e.currentTarget.getBoundingClientRect();
    mx.set(((e.clientX - b.left) / b.width - 0.5) * 2);
    my.set(((e.clientY - b.top) / b.height - 0.5) * 2);
  };

  const textY = useTransform(scrollYProgress, [0, 1], [0, 120]);
  const imgY = useTransform(scrollYProgress, [0, 1], [0, -90]);
  const imgRot = useTransform(scrollYProgress, [0, 1], [0, 7]);
  const imgScale = useTransform(scrollYProgress, [0, 1], [1, 0.92]);
  const fade = useTransform(scrollYProgress, [0, 0.8], [1, 0]);

  const collect = (e: React.MouseEvent<HTMLButtonElement>) => {
    setStars((n) => n + 1);
    burstConfetti(e.clientX, e.clientY, 18);
  };

  return (
    <section className="cx-hero" ref={ref} onPointerMove={onMove}>
      <div className="cx-hero-bg" aria-hidden="true" />

      <DriftShape scroll={scrollYProgress} mx={mx} my={my} depth={0.5} className="cx-shape cx-cloud cx-cloud--a" bob={7}>
        <Cloud size={120} strokeWidth={1.5} />
      </DriftShape>
      <DriftShape scroll={scrollYProgress} mx={mx} my={my} depth={0.8} className="cx-shape cx-cloud cx-cloud--b" bob={9}>
        <Cloud size={84} strokeWidth={1.5} />
      </DriftShape>
      <DriftShape scroll={scrollYProgress} mx={mx} my={my} depth={1.4} className="cx-shape cx-squig" bob={6}>
        <Squiggle className="cx-squiggle" />
      </DriftShape>
      <DriftShape scroll={scrollYProgress} mx={mx} my={my} depth={1.1} className="cx-shape cx-block cx-block--a" bob={5}>
        <span>A</span>
      </DriftShape>
      <DriftShape scroll={scrollYProgress} mx={mx} my={my} depth={1.7} className="cx-shape cx-block cx-block--b" bob={6}>
        <span>B</span>
      </DriftShape>
      <DriftShape scroll={scrollYProgress} mx={mx} my={my} depth={0.9} className="cx-shape cx-block cx-block--c" bob={8}>
        <span>1</span>
      </DriftShape>
      <DriftShape scroll={scrollYProgress} mx={mx} my={my} depth={1.3} className="cx-shape cx-pencil" bob={7}>
        <Pencil size={64} strokeWidth={1.6} />
      </DriftShape>

      {/* Stars you can actually catch. */}
      {[
        { c: 'cx-star--a', d: 1.2 },
        { c: 'cx-star--b', d: 1.8 },
        { c: 'cx-star--c', d: 0.7 },
      ].map((s) => (
        <DriftShape key={s.c} scroll={scrollYProgress} mx={mx} my={my} depth={s.d} className={`cx-shape cx-star ${s.c}`} bob={4 + s.d}>
          <button type="button" className="cx-star-btn" onClick={collect} aria-label="Catch a star">
            <StarShape />
          </button>
        </DriftShape>
      ))}

      <div className="cx-wrap cx-hero-grid">
        <motion.div className="cx-hero-copy" style={reduce ? undefined : { y: textY, opacity: fade }}>
          <motion.span
            className="cx-chip"
            initial={reduce ? false : { opacity: 0, y: 20, rotate: -4 }}
            animate={{ opacity: 1, y: 0, rotate: -2 }}
            transition={{ type: 'spring', stiffness: 160, damping: 14 }}
          >
            <Sparkles size={15} /> Foundation for Future Generals
          </motion.span>

          <h1 className="cx-h1" aria-label="Empowering the next generation of generals">
            <SplitWords text="Empowering the" />
            <br />
            <SplitWords text="Next Generation" className="cx-hl" delay={0.25} />
            <br />
            <SplitWords text="of Generals!" delay={0.5} />
          </h1>

          <motion.p
            className="cx-lead"
            initial={reduce ? false : { opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.9, duration: 0.7 }}
          >
            A co-educational private school in Jos, built on excellence, leadership and character. We
            nurture happy, confident children with the fear of God.
          </motion.p>

          <motion.div
            className="cx-actions"
            initial={reduce ? false : { opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 1.1, duration: 0.7 }}
          >
            <Link to="/admissions" className="cx-btn cx-btn--primary">
              Apply for Admission <ArrowRight size={20} />
            </Link>
            <Link to="/founders" className="cx-btn cx-btn--soft">
              Meet the Founders
            </Link>
          </motion.div>

          <motion.p
            className="cx-star-count"
            aria-live="polite"
            animate={{ scale: stars ? [1, 1.25, 1] : 1 }}
            key={stars}
          >
            <Star size={16} /> {stars === 0 ? 'Tap the floating stars!' : `${stars} star${stars === 1 ? '' : 's'} caught`}
          </motion.p>
        </motion.div>

        <motion.div
          className="cx-hero-visual"
          style={reduce ? undefined : { y: imgY, rotate: imgRot, scale: imgScale }}
          initial={reduce ? false : { opacity: 0, scale: 0.7, rotate: -10 }}
          animate={{ opacity: 1 }}
          transition={{ type: 'spring', stiffness: 70, damping: 14, delay: 0.2 }}
        >
          <div className="cx-photo-blob">
            <PhotoSlot src="/gallery/hero.jpg" alt="Pupils at Citadel of Highflyers" label="Photo: Pupils at Citadel" className="cx-photo" />
          </div>

          {/* Spinning round sticker. */}
          <div className="cx-sticker" aria-hidden="true">
            <svg viewBox="0 0 120 120" className="cx-sticker-ring">
              <defs>
                <path id="cx-ring" d="M60 60 m-44 0 a44 44 0 1 1 88 0 a44 44 0 1 1 -88 0" />
              </defs>
              <text>
                <textPath href="#cx-ring">Daycare to Grade 5 * Daycare to Grade 5 *</textPath>
              </text>
            </svg>
            <Rocket size={30} />
          </div>

          <motion.div
            className="cx-float-card cx-float-card--a"
            animate={reduce ? undefined : { y: [0, -14, 0], rotate: [-3, 2, -3] }}
            transition={{ duration: 5, repeat: Infinity, ease: 'easeInOut' }}
          >
            <span className="cx-fc-icon cx-tone-sky"><BookOpen size={20} /></span> Academic Excellence
          </motion.div>
          <motion.div
            className="cx-float-card cx-float-card--b"
            animate={reduce ? undefined : { y: [0, 16, 0], rotate: [3, -2, 3] }}
            transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut', delay: 0.4 }}
          >
            <span className="cx-fc-icon cx-tone-mint"><Smile size={20} /></span> Happy Learners
          </motion.div>
          <motion.div
            className="cx-float-card cx-float-card--c"
            animate={reduce ? undefined : { y: [0, -12, 0], rotate: [2, -3, 2] }}
            transition={{ duration: 7, repeat: Infinity, ease: 'easeInOut', delay: 0.8 }}
          >
            <span className="cx-fc-icon cx-tone-coral"><Sparkles size={20} /></span> Godly Character
          </motion.div>
        </motion.div>
      </div>

      <div className="cx-scroll-hint" aria-hidden="true">
        <span>Scroll</span>
        <i />
      </div>
    </section>
  );
};

/* ------------------------------------------------------------------ */
/* MARQUEE ribbons                                                     */
/* ------------------------------------------------------------------ */
const Ribbon = ({ reverse = false, tone }: { reverse?: boolean; tone: string }) => {
  const items = [...MARQUEE_WORDS, ...MARQUEE_WORDS];
  return (
    <div className={`cx-ribbon cx-ribbon--${tone} ${reverse ? 'is-reverse' : ''}`} aria-hidden="true">
      <div className="cx-ribbon-track">
        {[0, 1].map((k) => (
          <div className="cx-ribbon-set" key={k}>
            {items.map((w, i) => (
              <span key={`${k}-${i}`}>
                {w}
                <StarShape className="cx-ribbon-star" />
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* JOURNEY -- pinned; scrolling down pushes the track sideways         */
/* ------------------------------------------------------------------ */
const Journey = () => {
  const reduce = useReducedMotion();
  const outer = useRef<HTMLElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);
  const { scrollYProgress } = useScroll({ target: outer, offset: ['start start', 'end end'] });
  const p = useSpring(scrollYProgress, { stiffness: 90, damping: 22, mass: 0.5 });
  const x = useTransform(p, [0, 1], [0, -shift]);
  const rocketLeft = useTransform(p, [0, 1], ['2%', '94%']);
  const barWidth = useTransform(p, [0, 1], ['0%', '100%']);

  useLayoutEffect(() => {
    const measure = () => {
      if (!track.current) return;
      setShift(Math.max(0, track.current.scrollWidth - window.innerWidth));
    };
    measure();
    window.addEventListener('resize', measure);
    const t = window.setTimeout(measure, 600); // after fonts/images settle
    return () => {
      window.removeEventListener('resize', measure);
      window.clearTimeout(t);
    };
  }, []);

  const body = (
    <>
      <div className="cx-wrap cx-journey-head">
        <span className="cx-chip cx-chip--sun"><Compass size={15} /> Our learning journey</span>
        <h2 className="cx-h2">
          <SplitWords text="From first steps to future generals" />
        </h2>
      </div>

      <div className="cx-journey-viewport">
        <motion.div className="cx-journey-track" ref={track} style={reduce ? undefined : { x }}>
          {STAGES.map((s, i) => (
            <article className={`cx-stage cx-tone-${s.tone}`} key={s.title} style={{ ['--tilt' as string]: `${i % 2 ? 2.5 : -2.5}deg` }}>
              <span className="cx-stage-tag">{s.tag}</span>
              <span className="cx-stage-icon"><s.icon size={44} strokeWidth={1.8} /></span>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
              <span className="cx-stage-num" aria-hidden="true">{i + 1}</span>
            </article>
          ))}
          <article className="cx-stage cx-stage--final">
            <Rocket size={56} />
            <h3>Future General!</h3>
            <p>Ready for the next adventure.</p>
          </article>
        </motion.div>
      </div>

      {!reduce && (
        <div className="cx-roadbar" aria-hidden="true">
          <div className="cx-road">
            <motion.i className="cx-road-fill" style={{ width: barWidth }} />
          </div>
          <motion.span className="cx-road-rocket" style={{ left: rocketLeft }}>
            <Rocket size={26} />
          </motion.span>
        </div>
      )}
    </>
  );

  return (
    <section className={`cx-journey ${reduce ? 'cx-journey--static' : ''}`} ref={outer}>
      <div className="cx-journey-pin">{body}</div>
    </section>
  );
};

/* ------------------------------------------------------------------ */
/* THE CITADEL DIFFERENCE                                              */
/* ------------------------------------------------------------------ */
const Difference = () => (
  <section className="cx-section cx-diff">
    <div className="cx-wrap">
      <div className="cx-center">
        <span className="cx-chip cx-chip--mint"><Star size={15} /> Why families pick us</span>
        <h2 className="cx-h2"><SplitWords text="The Citadel Difference" /></h2>
        <p className="cx-sub">
          We don't just teach; we prepare generals for the battle of life with a blend of academic rigour
          and spiritual foundation.
        </p>
      </div>

      <div className="cx-diff-grid">
        <ScrubIn from="left" className="cx-diff-main">
          <div className="cx-card cx-card--video">
            <div className="cx-video">
              <iframe
                src={CHANNEL_PREVIEW_EMBED}
                title="Citadel of Highflyers Int'l Academy on YouTube"
                loading="lazy"
                allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
              <a href={YOUTUBE_CHANNEL_URL} target="_blank" rel="noreferrer" className="cx-video-cta">
                <Video size={16} /> Visit our channel &amp; subscribe
              </a>
            </div>
            <div className="cx-card-body">
              <h3>Holistic Learning Environment</h3>
              <p>Our curriculum blends international standards with local values, so pupils are globally competitive.</p>
              <ul className="cx-checks">
                <li><CheckCircle size={18} /> British-Nigerian Integrated Curriculum</li>
                <li><CheckCircle size={18} /> STEM &amp; Digital Literacy for every grade</li>
                <li><CheckCircle size={18} /> Personalised attention with small class sizes</li>
              </ul>
            </div>
          </div>
        </ScrubIn>

        <div className="cx-diff-side">
          {[
            { icon: Users, tone: 'sun', t: 'Elite Educators', p: 'Our staff are mentors trained to handle the unique developmental needs of every child.', from: 'right' as const },
            { icon: Video, tone: 'sky', t: 'Interactive Media', p: 'We use digital tools and video resources to make learning fun and memorable.', from: 'up' as const },
            { icon: Sparkles, tone: 'pink', t: 'Moral Foundation', p: 'Rooted in faith, we instill discipline, integrity and honour in every child.', from: 'right' as const },
          ].map((c, i) => (
            <ScrubIn key={c.t} from={c.from} rotate={i % 2 ? 1.5 : -1.5}>
              <Tilt className={`cx-mini cx-tone-${c.tone}`}>
                <span className="cx-mini-icon"><c.icon size={26} /></span>
                <div>
                  <h4>{c.t}</h4>
                  <p>{c.p}</p>
                </div>
              </Tilt>
            </ScrubIn>
          ))}
        </div>
      </div>
    </div>
  </section>
);

/* ------------------------------------------------------------------ */
/* VISION & MISSION -- cards that stack over one another as you scroll */
/* ------------------------------------------------------------------ */
const VisionMission = () => {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end start'] });
  const visionRot = useTransform(scrollYProgress, [0.2, 0.6], [-6, -1.5]);
  const missionRot = useTransform(scrollYProgress, [0.2, 0.6], [6, 1.5]);

  return (
    <section className="cx-section cx-vm">
      <div className="cx-wrap">
        <div className="cx-center">
          <span className="cx-chip cx-chip--pink"><Heart size={15} /> What drives us</span>
          <h2 className="cx-h2"><SplitWords text="Our Vision & Mission" /></h2>
          <p className="cx-sub">The purpose that guides everything we do at Citadel of Highflyers.</p>
        </div>

        <div className="cx-vm-grid" ref={ref}>
          <ScrubIn from="left" distance={1.3}>
            <motion.div className="cx-vm-card cx-vm-card--vision" style={reduce ? undefined : { rotate: visionRot }} whileHover={{ y: -8, scale: 1.02 }}>
              <span className="cx-vm-icon"><Eye size={34} /></span>
              <h3>Our Vision</h3>
              <p>We are poised to raise Godly future generals.</p>
            </motion.div>
          </ScrubIn>
          <ScrubIn from="right" distance={1.3}>
            <motion.div className="cx-vm-card cx-vm-card--mission" style={reduce ? undefined : { rotate: missionRot }} whileHover={{ y: -8, scale: 1.02 }}>
              <span className="cx-vm-icon"><Compass size={34} /></span>
              <h3>Our Mission</h3>
              <p>
                To create an enabling environment where children, through divine wisdom, are raised
                spiritually, socially, emotionally, morally and academically to become future generals.
              </p>
            </motion.div>
          </ScrubIn>
        </div>

        <div className="cx-trust">
          <h3><Star size={22} /> You can trust us for</h3>
          <div className="cx-bubbles">
            {TRUST.map((t, i) => (
              <motion.span
                key={t}
                className={`cx-bubble cx-bubble--${i % 6}`}
                initial={reduce ? false : { opacity: 0, scale: 0.3, y: 40 }}
                whileInView={{ opacity: 1, scale: 1, y: 0 }}
                viewport={{ once: true, amount: 0.8 }}
                transition={{ type: 'spring', stiffness: 220, damping: 12, delay: i * 0.09 }}
                whileHover={{ scale: 1.08, rotate: i % 2 ? 2 : -2 }}
              >
                <CheckCircle size={18} /> {t}
              </motion.span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};

/* ------------------------------------------------------------------ */
/* GALLERY -- polaroids fly in from every side                         */
/* ------------------------------------------------------------------ */
const POLAROID_FROM = ['left', 'up', 'right', 'spin', 'down', 'zoom'] as const;
const POLAROID_TILT = [-4, 3, -2, 4, -3, 2.5];

const GalleryStrip = () => (
  <section className="cx-section cx-gallery" id="gallery-section">
    <div className="cx-wrap">
      <div className="cx-center">
        <span className="cx-chip cx-chip--sky"><Palette size={15} /> Snapshots</span>
        <h2 className="cx-h2"><SplitWords text="Glimpses of Excellence" /></h2>
        <p className="cx-sub">Classroom life, sports, excursions and school activities. Tap any photo for the full gallery.</p>
      </div>

      <div className="cx-polaroids">
        {GALLERY_PHOTOS.slice(0, 6).map((photo, i) => (
          <ScrubIn key={photo.file} from={POLAROID_FROM[i % 6]} rotate={POLAROID_TILT[i % 6]} className={`cx-polaroid-slot cx-slot-${i % 3}`}>
            <Link to="/gallery" className="cx-polaroid">
              <PhotoSlot src={`/gallery/${photo.file}`} alt={photo.label} label={photo.label} className="cx-polaroid-img" />
              <span className="cx-polaroid-cap">
                <em>{photo.category}</em>
                {photo.label}
              </span>
            </Link>
          </ScrubIn>
        ))}
      </div>

      <div className="cx-center cx-mt">
        <Link to="/gallery" className="cx-btn cx-btn--primary">
          View Full Gallery <ArrowRight size={18} />
        </Link>
      </div>
    </div>
  </section>
);

/* ------------------------------------------------------------------ */
/* CTA -- a rocket lifts off as you arrive                             */
/* ------------------------------------------------------------------ */
const LaunchCta = () => {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLElement>(null);
  const seen = useInView(ref, { amount: 0.5, once: true });
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end start'] });
  const rocketY = useTransform(scrollYProgress, [0, 0.5, 1], [240, 0, -320]);
  const rocketX = useTransform(scrollYProgress, [0, 1], [-30, 40]);
  const smokeScale = useTransform(scrollYProgress, [0.2, 0.55], [0.2, 1.2]);
  const year = new Date().getFullYear();

  useEffect(() => {
    if (!seen || !ref.current) return;
    const b = ref.current.getBoundingClientRect();
    burstConfetti(b.left + b.width / 2, b.top + b.height * 0.35, 40);
  }, [seen]);

  return (
    <section className="cx-cta" ref={ref}>
      <div className="cx-wrap cx-cta-inner">
        <ScrubIn from="up" className="cx-cta-copy">
          <h2 className="cx-h2 cx-h2--light">Join the family of Highflyers!</h2>
          <p>Admissions are now open for the {year}/{year + 1} academic session.</p>
          <div className="cx-actions">
            <Link
              to="/admissions"
              className="cx-btn cx-btn--sun"
              onPointerEnter={(e) => burstConfetti(e.clientX, e.clientY, 14)}
            >
              Apply for Admission <ArrowRight size={20} />
            </Link>
            <a href={WHATSAPP_LINK} target="_blank" rel="noopener noreferrer" className="cx-btn cx-btn--ghost-light">
              <MessageCircle size={20} /> Chat on WhatsApp
            </a>
          </div>
        </ScrubIn>

        <div className="cx-cta-stage" aria-hidden="true">
          <motion.div className="cx-smoke" style={reduce ? undefined : { scale: smokeScale }} />
          <motion.div className="cx-big-rocket" style={reduce ? undefined : { y: rocketY, x: rocketX }}>
            <Rocket size={150} strokeWidth={1.4} />
          </motion.div>
          <StarShape className="cx-cta-star cx-cta-star--a" />
          <StarShape className="cx-cta-star cx-cta-star--b" />
          <StarShape className="cx-cta-star cx-cta-star--c" />
        </div>
      </div>
    </section>
  );
};

/* ------------------------------------------------------------------ */
/* Back to top                                                         */
/* ------------------------------------------------------------------ */
const TopButton = () => {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const on = () => setShow(window.scrollY > 700);
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  return (
    <motion.button
      type="button"
      className="cx-top"
      aria-label="Back to top"
      initial={false}
      animate={{ opacity: show ? 1 : 0, y: show ? 0 : 40, pointerEvents: show ? 'auto' : 'none' }}
      onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
    >
      <ChevronUp size={22} />
    </motion.button>
  );
};

const Design = () => (
  <div className="cx-root">
    <SiteNav />
    <main>
      <Hero />
      <Ribbon tone="grape" />
      <Journey />
      <Ribbon tone="sun" reverse />
      <Difference />
      <VisionMission />
      <GalleryStrip />
      <LaunchCta />
    </main>
    <SiteFooter />
    <TopButton />
  </div>
);

export default Design;

import { useEffect, useState } from "react";
import heroLarge from "@/assets/login/login-hero-1200.webp";
import heroSmall from "@/assets/login/login-hero-720.webp";

/**
 * The motivational side of the sign-in pages.
 *
 * Photo: "Person presenting on a stand-up desk" by Flipsnack on Unsplash (Unsplash License),
 * https://unsplash.com/photos/vKhHs0ZUP5Q. Saved locally and converted to WebP, so nothing is
 * loaded from another site at runtime. To use another photo, replace the two files in
 * src/assets/login/ (same names) and adjust HERO_FOCUS if the face is elsewhere.
 */
const MOTIVATION = [
  "Your next conversation could change your future.",
  "Speak with confidence. Learn every day. Grow professionally.",
  "Every conversation makes you better.",
];
const HERO_FOCUS = "55% 38%";
const ROTATE_MS = 7000;

function prefersReducedMotion() {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Cycles through the messages; stays on the first one when the user prefers reduced motion. */
function useRotatingMessage() {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (prefersReducedMotion()) return;
    const id = window.setInterval(() => setIndex((i) => (i + 1) % MOTIVATION.length), ROTATE_MS);
    return () => window.clearInterval(id);
  }, []);
  return index;
}

function HeroImage({ className }: { className?: string }) {
  return (
    <img
      src={heroLarge}
      srcSet={`${heroSmall} 720w, ${heroLarge} 1200w`}
      sizes="(min-width: 1024px) 60vw, 100vw"
      alt=""
      decoding="async"
      fetchPriority="high"
      className={className}
      style={{ objectPosition: HERO_FOCUS }}
    />
  );
}

/** Large photo panel shown beside the form on wide screens. */
export function AuthHero() {
  const index = useRotatingMessage();
  return (
    <section
      aria-label="About English Coach AI"
      className="relative hidden overflow-hidden bg-slate-950 text-white lg:flex lg:w-1/2 lg:flex-col xl:w-[55%]"
    >
      <HeroImage className="absolute inset-0 size-full object-cover" />
      {/* Dark gradient keeps the white text readable in light and dark themes. */}
      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-slate-950/55 to-slate-950/30" aria-hidden />
      <div className="absolute inset-0 bg-gradient-to-r from-indigo-950/40 to-transparent" aria-hidden />
      <div className="relative flex items-center gap-2.5 p-8">
        <img src="/favicon.svg" alt="" className="size-8" />
        <span className="text-base font-semibold tracking-tight">English Coach AI</span>
      </div>
      <div className="relative mt-auto max-w-xl p-8 pb-12 xl:p-12 xl:pb-16">
        <h2 className="text-3xl font-semibold leading-tight tracking-tight xl:text-4xl">
          Speak Better. Think Clearly. Grow Confidently.
        </h2>
        <p className="mt-3 text-base text-white/80 xl:text-lg">Build your communication skills, one conversation at a time.</p>
        <figure className="mt-8 border-l-2 border-indigo-300/80 pl-4">
          <blockquote key={index} className="auth-quote text-lg font-medium text-white/95">
            “{MOTIVATION[index]}”
          </blockquote>
        </figure>
        <div className="mt-4 flex gap-1.5" aria-hidden>
          {MOTIVATION.map((m, i) => (
            <span key={m} className={i === index ? "h-1 w-6 rounded-full bg-white/90" : "h-1 w-2 rounded-full bg-white/35"} />
          ))}
        </div>
      </div>
      <p className="relative px-8 pb-4 text-[11px] text-white/45">Photo: Flipsnack on Unsplash</p>
    </section>
  );
}

/** Compact banner shown above the form on phones and tablets. */
export function AuthHeroCompact() {
  const index = useRotatingMessage();
  return (
    <section aria-label="About English Coach AI" className="relative overflow-hidden bg-slate-950 text-white lg:hidden">
      <HeroImage className="absolute inset-0 size-full object-cover" />
      <div className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/70 to-slate-950/40" aria-hidden />
      <div className="relative px-5 pb-6 pt-14 sm:px-8 sm:pb-8 sm:pt-16">
        <div className="flex items-center gap-2">
          <img src="/favicon.svg" alt="" className="size-6" />
          <span className="text-sm font-semibold">English Coach AI</span>
        </div>
        <h2 className="mt-3 max-w-md text-xl font-semibold leading-snug sm:text-2xl">Speak Better. Think Clearly. Grow Confidently.</h2>
        <p key={index} className="auth-quote mt-1.5 max-w-md text-sm text-white/80">
          {MOTIVATION[index]}
        </p>
      </div>
    </section>
  );
}

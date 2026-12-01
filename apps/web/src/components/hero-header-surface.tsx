import { LazyMotion } from "motion/react";
import * as m from "motion/react-m";
import { useEffect, useState } from "react";

const loadAnimation = () =>
  import("./hero-header-motion").then(({ domAnimation }) => domAnimation);

export default function HeroHeaderSurface() {
  const [scrolled, setScrolled] = useState(() => window.scrollY > 24);
  const [reducedMotion, setReducedMotion] = useState(
    () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  );

  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 24);
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    const updateMotion = () => setReducedMotion(preference.matches);
    window.addEventListener("scroll", update, { passive: true });
    preference.addEventListener("change", updateMotion);
    update();
    return () => {
      window.removeEventListener("scroll", update);
      preference.removeEventListener("change", updateMotion);
    };
  }, []);

  return (
    <LazyMotion features={loadAnimation} strict>
      <m.div
        className="bg-background/80 pointer-events-none absolute inset-0 -z-10 border-b backdrop-blur-md"
        aria-hidden="true"
        initial={false}
        animate={{ opacity: scrolled ? 1 : 0 }}
        transition={{ duration: reducedMotion ? 0 : 0.2, ease: "easeOut" }}
      />
    </LazyMotion>
  );
}

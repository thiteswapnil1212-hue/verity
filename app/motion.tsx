"use client";
import { useEffect } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { animate } from "motion";

/**
 * Portfolio-grade motion layer, every animation has a job:
 * Lenis smooth scroll synced to GSAP ScrollTrigger reveals (guide the eye
 * down the story), magnetic primary CTAs (invite the click), proof-card
 * tilt (inspect the card), Motion press feedback on buttons.
 * Fully disabled for prefers-reduced-motion and coarse pointers (tilt/magnetic).
 */
export default function MotionLayer() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    gsap.registerPlugin(ScrollTrigger);
    const fine = window.matchMedia("(pointer: fine)").matches;

    const lenis = new Lenis({ duration: 1.05, smoothWheel: true });
    lenis.on("scroll", ScrollTrigger.update);
    const raf = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(raf);
    gsap.ticker.lagSmoothing(0);

    const ctx = gsap.context(() => {
      // Scroll reveal: sections/panels rise once as they enter — story order.
      gsap.utils.toArray<HTMLElement>(
        ".lp-compare,.lp-section,.lp-checks,.lp-audience,.lp-faq2,.lp-final2,.lp-steps3>li,.lp-cases>div,.lp-sees>div,.lp-privacy>div,.panel,.kpi"
      ).forEach((el) => {
        gsap.fromTo(el, { y: 28, opacity: 0 }, {
          y: 0, opacity: 1, duration: 0.7, ease: "power3.out",
          scrollTrigger: { trigger: el, start: "top 88%", once: true },
        });
      });
      // Hero entrance: copy then proof card.
      gsap.fromTo(".lp-hero-copy>*", { y: 24, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.7, stagger: 0.08, ease: "power3.out" });
      gsap.fromTo(".lp-window", { y: 32, opacity: 0, rotateX: 4 },
        { y: 0, opacity: 1, rotateX: 0, duration: 0.9, delay: 0.15, ease: "power3.out" });
    });

    const cleanups: Array<() => void> = [];
    if (fine) {
      // Magnetic primary buttons: pull toward cursor, spring back on leave.
      document.querySelectorAll<HTMLElement>(".lp-cta.big,.btn:not(.small)").forEach((el) => {
        const move = (e: PointerEvent) => {
          const r = el.getBoundingClientRect();
          gsap.to(el, { x: (e.clientX - r.left - r.width / 2) * 0.22,
            y: (e.clientY - r.top - r.height / 2) * 0.32, duration: 0.35, ease: "power3.out" });
        };
        const leave = () => gsap.to(el, { x: 0, y: 0, duration: 0.55, ease: "elastic.out(1,0.45)" });
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerleave", leave);
        cleanups.push(() => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerleave", leave); });
      });
      // Proof-card tilt: inspect like a physical card, max 6 degrees.
      document.querySelectorAll<HTMLElement>(".lp-window,.card").forEach((el) => {
        el.style.transformStyle = "preserve-3d";
        const move = (e: PointerEvent) => {
          const r = el.getBoundingClientRect();
          const px = (e.clientX - r.left) / r.width - 0.5;
          const py = (e.clientY - r.top) / r.height - 0.5;
          gsap.to(el, { rotateY: px * 10, rotateX: -py * 8, transformPerspective: 900, duration: 0.4, ease: "power2.out" });
        };
        const leave = () => gsap.to(el, { rotateX: 0, rotateY: 0, duration: 0.7, ease: "power3.out" });
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerleave", leave);
        cleanups.push(() => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerleave", leave); });
      });
    }
    // Motion press feedback (UI micro-interaction).
    const press = (e: PointerEvent) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>(".lp-cta,.btn,button");
      if (el && !el.hasAttribute("disabled")) animate(el, { scale: [1, 0.97, 1] }, { duration: 0.28 });
    };
    document.addEventListener("pointerdown", press);
    cleanups.push(() => document.removeEventListener("pointerdown", press));

    return () => {
      cleanups.forEach((fn) => fn());
      ctx.revert();
      gsap.ticker.remove(raf);
      lenis.destroy();
    };
  }, []);
  return null;
}

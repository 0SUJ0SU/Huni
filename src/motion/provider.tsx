"use client";

import { domMax, LazyMotion, MotionConfig } from "motion/react";
import type { ReactNode } from "react";
import { spring } from "./tokens";

/**
 * Wraps the app once. reducedMotion="user": when the phone asks for reduced
 * motion, Motion drops transforms and layout movement and keeps opacity, so
 * pushes and sheets become cross-fades. LazyMotion with `strict` keeps the
 * bundle small and requires the `m` components from ./react.
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={domMax} strict>
      <MotionConfig reducedMotion="user" transition={spring("default")}>
        {children}
      </MotionConfig>
    </LazyMotion>
  );
}

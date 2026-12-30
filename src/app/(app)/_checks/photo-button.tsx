"use client";

import { type ReactNode, useRef } from "react";
import { Button } from "@/components/button";
import type { ButtonVariant } from "@/components/button-class";

/** A button that takes or picks a photo. `camera` opens the camera straight away on a phone, which the plain picker doesn't always offer. */
export function PhotoButton({
  onFile,
  camera,
  label,
  pending,
  variant = "white",
  className,
  children,
}: {
  onFile: (file: File) => void;
  camera?: boolean;
  label?: string;
  pending?: boolean;
  variant?: ButtonVariant;
  className?: string;
  children: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        accept="image/*"
        capture={camera ? "environment" : undefined}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Cleared so picking the same file again still counts.
          event.target.value = "";
          if (file) onFile(file);
        }}
      />
      <Button variant={variant} edge aria-label={label} pending={pending} className={className} onClick={() => input.current?.click()}>
        {children}
      </Button>
    </>
  );
}

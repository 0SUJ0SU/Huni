import type { LucideIcon, LucideProps } from "lucide-react";

/** Lucide-style line icons: 20px, stroke 1.75, round caps, coloured by their text. Always decorative. */
export function Icon({ icon: Glyph, size = 20, ...props }: { icon: LucideIcon; size?: 16 | 18 | 20 | 28 } & Omit<LucideProps, "ref">) {
  return <Glyph size={size} strokeWidth={1.75} aria-hidden="true" focusable="false" {...props} />;
}

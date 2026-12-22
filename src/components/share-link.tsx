"use client";

import { Check, Share2 } from "lucide-react";
import { useState } from "react";
import { Button } from "./button";
import { Icon } from "./icon";

/**
 * Shares a link through the phone's share sheet (Web Share API). Without one,
 * it copies the link and says so on the button for a moment.
 */
export function ShareLink({ url, title, text, label, copiedLabel, className }: { url: string; title: string; text: string; label: string; copiedLabel: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const share = async () => {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, text, url });
      } catch {
        // Closing the share sheet rejects too, which is fine.
      }
      return;
    }
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <Button onClick={share} className={className}>
      <Icon icon={copied ? Check : Share2} />
      <span aria-live="polite">{copied ? copiedLabel : label}</span>
    </Button>
  );
}

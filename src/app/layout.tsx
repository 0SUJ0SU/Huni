import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { MotionProvider } from "@/motion/provider";
import { MOTION_CSS } from "@/motion/tokens";
import { resolveThemePreference } from "@/theme/resolve";
import { serverTheme, THEME_SCRIPT } from "@/theme/theme";
import { bricolage, instrument } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: "Huni",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const [preference, locale] = await Promise.all([resolveThemePreference(), getLocale()]);
  return (
    // The theme script may change data-theme before React hydrates.
    <html
      lang={locale}
      data-theme={serverTheme(preference)}
      data-theme-pref={preference}
      className={`${bricolage.variable} ${instrument.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <style dangerouslySetInnerHTML={{ __html: MOTION_CSS }} />
      </head>
      <body>
        <NextIntlClientProvider>
          <MotionProvider>{children}</MotionProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

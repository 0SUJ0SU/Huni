import { Bricolage_Grotesque, Instrument_Sans } from "next/font/google";

/** Titles and numbers: Bricolage Grotesque, with its optical size axis (12–96). */
export const bricolage = Bricolage_Grotesque({
  subsets: ["latin"],
  axes: ["opsz"],
  variable: "--font-bricolage",
  display: "swap",
});

/** Text: Instrument Sans, 400 to 600. */
export const instrument = Instrument_Sans({
  subsets: ["latin"],
  variable: "--font-instrument",
  display: "swap",
});

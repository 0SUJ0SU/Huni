import type { Locale } from "./config";
import type { Messages } from "./messages";

// Typed messages: a key that isn't in messages/en.json fails typecheck.
declare module "next-intl" {
  interface AppConfig {
    Locale: Locale;
    Messages: Messages;
  }
}

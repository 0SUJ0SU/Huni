import type { KosTimeZone } from "@/i18n/format";

/**
 * Picks the kos time zone from its address (spec section 10, Set up your kos):
 * WIB for Sumatra, Java and West and Central Kalimantan; WITA for Bali, Nusa
 * Tenggara, South, East and North Kalimantan and Sulawesi; WIT for Maluku and
 * Papua. Indonesian addresses end with the city and province, so when several
 * places appear ("Jl. Jawa, Makassar") the one written last wins. Null when
 * nothing matches; the owner can always change it.
 */
const PLACES: Record<KosTimeZone, string[]> = {
  "Asia/Jakarta": [
    "aceh", "banda aceh", "medan", "sumatera", "sumatra", "padang", "riau", "pekanbaru", "batam", "jambi", "palembang",
    "bengkulu", "lampung", "bandar lampung", "bangka", "belitung", "pangkal pinang", "jakarta", "bogor", "depok",
    "tangerang", "bekasi", "banten", "serang", "cilegon", "bandung", "cimahi", "cirebon", "tasikmalaya", "sukabumi",
    "jawa", "semarang", "solo", "surakarta", "yogyakarta", "jogja", "jogjakarta", "magelang", "purwokerto", "tegal",
    "pekalongan", "surabaya", "malang", "sidoarjo", "kediri", "madiun", "jember", "banyuwangi", "madura",
    "kalimantan barat", "kalbar", "pontianak", "singkawang", "kalimantan tengah", "kalteng", "palangka raya", "palangkaraya", "sampit",
  ],
  "Asia/Makassar": [
    "bali", "denpasar", "badung", "gianyar", "kuta", "ubud", "nusa tenggara", "ntb", "ntt", "mataram", "lombok", "sumbawa",
    "bima", "kupang", "flores", "labuan bajo", "kalimantan selatan", "kalsel", "banjarmasin", "banjarbaru",
    "kalimantan timur", "kaltim", "balikpapan", "samarinda", "bontang", "kalimantan utara", "kaltara", "tarakan",
    "sulawesi", "makassar", "manado", "palu", "kendari", "gorontalo", "mamuju", "bitung", "parepare",
  ],
  "Asia/Jayapura": ["maluku", "ambon", "ternate", "tidore", "papua", "jayapura", "sorong", "manokwari", "merauke", "timika", "nabire", "biak"],
};

const patterns = Object.entries(PLACES).flatMap(([zone, names]) =>
  names.map((name) => ({
    zone: zone as KosTimeZone,
    // Whole words only: no letter just before or after ("Balikan" isn't Bali).
    re: new RegExp(String.raw`(?<!\p{L})${name.replace(/ /g, String.raw`\s+`)}(?!\p{L})`, "giu"),
  })),
);

export function zoneFromAddress(address: string): KosTimeZone | null {
  let best: { zone: KosTimeZone; at: number } | null = null;
  for (const { zone, re } of patterns) {
    for (const match of address.matchAll(re)) {
      const end = match.index + match[0].length;
      if (!best || end > best.at) best = { zone, at: end };
    }
  }
  return best?.zone ?? null;
}

/** The facilities a room type can tick, in the order the chips show them. Their names are messages under `facility`. */
export const FACILITY_KEYS = ["ac", "own_bathroom", "water_heater", "wardrobe", "desk", "window", "bed", "fan"] as const;
export type FacilityKey = (typeof FACILITY_KEYS)[number];

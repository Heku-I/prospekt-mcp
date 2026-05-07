import { z } from "zod";

const PROPERTY_TYPE = z.enum(["leilighet", "enebolig", "rekkehus", "tomannsbolig", "hytte", "tomt"]);

export const TAG_VOCABULARY = [
  "balkong","terrasse","hage","heis","parkering","garasje","bod","kjeller","loftsbod","peis",
  "bredbånd","fiber",
  "near_t-bane","near_trikk","near_bybane","near_train","near_bus","near_transit",
  "sea_view","view","light","quiet",
  "pet_friendly","home_office",
  "ground_floor","top_floor","corner",
  "south_facing","north_facing"
] as const;

export type Tag = (typeof TAG_VOCABULARY)[number];

const tagSchema = z.enum(TAG_VOCABULARY);

export const profileSchema = z.object({
  name: z.string().min(1),
  created_at: z.string(),
  query_type: z.enum(["buy", "rent"]),

  hard_filters: z.object({
    price_max: z.number().int().nonnegative().optional(),
    bedrooms_min: z.number().int().nonnegative().optional(),
    property_type: z.array(PROPERTY_TYPE).optional(),
    kommune: z.array(z.string()).optional(),
    kommune_exclude: z.array(z.string()).optional(),
    region: z.array(z.string()).optional(),
    area_min: z.number().int().nonnegative().optional(),
    area_max: z.number().int().nonnegative().optional(),
  }).optional(),

  must_have: z.array(tagSchema).optional(),
  nice_to_have: z.array(tagSchema).optional(),
  dealbreakers: z.array(tagSchema).optional(),

  byggeår_pref: z.object({
    min: z.number().int().optional(),
    max: z.number().int().optional(),
    weight: z.number().min(0).max(1).optional(),
  }).optional(),

  fellesgjeld_aversion: z.number().min(0).max(1).optional(),
  oppussingsobjekt_tolerance: z.enum(["none", "ok", "love"]).optional(),

  commute_targets: z.array(z.object({
    label: z.string(),
    address: z.string(),
    max_minutes: z.number().int().positive().optional(),
    mode: z.enum(["transit", "bike", "car"]),
  })).optional(),

  free_text_notes: z.string().optional(),

  diligence_strictness: z.enum(["never", "for_below_market", "for_top_picks", "always"]),
});

export type Profile = z.infer<typeof profileSchema>;

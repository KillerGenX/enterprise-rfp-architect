import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { SolutionBlueprintResponse } from "./types";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (!cachedClient) {
    cachedClient = createClient(supabaseUrl, supabaseAnonKey);
  }
  return cachedClient;
}

export interface SavedBlueprintRow {
  id: string;
  blueprint_id: string;
  client_label: string;
  mode_used: "demo" | "live";
  net_three_year_tco_usd: number;
  provider_gross_margin_pct: number;
  payload: SolutionBlueprintResponse;
  created_at: string;
}

export async function saveBlueprintToSupabase(
  userId: string,
  blueprint: SolutionBlueprintResponse
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error("Supabase is not configured in environment variables.");
  }
  const { error } = await client.from("rfp_blueprints").insert({
    user_id: userId,
    blueprint_id: blueprint.blueprint_id,
    client_label: blueprint.client_label,
    mode_used: blueprint.mode_used,
    net_three_year_tco_usd: blueprint.tco_financials.net_three_year_tco_usd,
    provider_gross_margin_pct: blueprint.tco_financials.provider_gross_margin_pct,
    payload: blueprint,
  });
  if (error) throw new Error(error.message);
}

export async function listSavedBlueprints(): Promise<SavedBlueprintRow[]> {
  const client = getSupabaseClient();
  if (!client) return [];
  const { data, error } = await client
    .from("rfp_blueprints")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(10);
  if (error) throw new Error(error.message);
  return (data || []) as SavedBlueprintRow[];
}

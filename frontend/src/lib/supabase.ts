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

export async function saveBlueprintToSupabase(
  userId: string,
  blueprint: SolutionBlueprintResponse
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error("Supabase environment variables are not configured.");
  }
  const { error } = await client.from("rfp_blueprints").insert({
    user_id: userId,
    blueprint_id: blueprint.blueprint_id,
    client_label: blueprint.client_label,
    mode_used: blueprint.mode_used,
    output_language: blueprint.output_language,
    currency: blueprint.currency,
    net_contract_tco: blueprint.tco_financials.net_contract_tco,
    provider_gross_margin_pct: blueprint.tco_financials.provider_gross_margin_pct,
    payload: blueprint,
  });
  if (error) throw new Error(error.message);
}

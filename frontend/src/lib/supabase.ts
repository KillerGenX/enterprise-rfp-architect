import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { ProjectRecord } from "./types";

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

/**
 * Best-effort cloud sync of a Project thread into Supabase `rfp_projects` (RLS-protected).
 * Silently skips if the user hasn't executed docs/supabase_schema.sql in SQL Editor yet.
 */
export async function syncProjectToSupabase(
  userId: string,
  project: ProjectRecord
): Promise<{ synced: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { synced: false };

  const { error } = await client.from("rfp_projects").upsert(
    {
      id: project.id,
      user_id: userId,
      title: project.title,
      client_label: project.client_label,
      input_type: project.input_type,
      output_language: project.output_language,
      currency: project.currency,
      brief_text: project.brief_text,
      sources_json: project.sources,
      blueprint_json: project.blueprint,
      net_tco: project.net_tco,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "id" }
  );

  if (error) {
    return { synced: false, error: error.message };
  }
  return { synced: true };
}

export async function syncCatalogItemToSupabase(
  userId: string,
  item: { service_id: string; treatment: string; billing_model: string }
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  await client.from("product_catalog").upsert(
    {
      user_id: userId,
      service_id: item.service_id,
      treatment: item.treatment,
      billing_model: item.billing_model,
      payload_json: item,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,service_id" }
  );
}

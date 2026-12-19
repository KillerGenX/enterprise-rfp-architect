"use client";

import { useState } from "react";
import { Lock, X } from "lucide-react";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import type { AuthSession } from "@/lib/types";

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (session: AuthSession) => void;
}

export function AuthModal({ open, onClose, onAuthenticated }: AuthModalProps) {
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [localWorkspaceId, setLocalWorkspaceId] = useState("architect@enterprise.id");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSupabaseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const client = getSupabaseClient();
    if (!client) return;

    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      if (isSignUp) {
        const { data, error: signUpErr } = await client.auth.signUp({
          email,
          password,
        });
        if (signUpErr) throw signUpErr;
        if (data.user && data.session) {
          onAuthenticated({
            userId: data.user.id,
            email: data.user.email || email,
            accessToken: data.session.access_token,
            authType: "supabase",
          });
          onClose();
        } else {
          setMessage("Check your inbox to confirm your Supabase account, then sign in.");
        }
      } else {
        const { data, error: signInErr } = await client.auth.signInWithPassword({
          email,
          password,
        });
        if (signInErr) throw signInErr;
        if (data.user && data.session) {
          onAuthenticated({
            userId: data.user.id,
            email: data.user.email || email,
            accessToken: data.session.access_token,
            authType: "supabase",
          });
          onClose();
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  };

  const handleLocalWorkspaceSignIn = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = localWorkspaceId.trim();
    if (!clean) return;
    onAuthenticated({
      userId: clean,
      email: clean,
      authType: "local_workspace",
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#12151B] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-stone-200 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <h2 className="text-sm font-semibold">
              Multi-User Workspace Sign In
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-stone-400 hover:text-stone-700 dark:hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5">
          {isSupabaseConfigured ? (
            <form onSubmit={handleSupabaseSubmit} className="space-y-3.5">
              {error && (
                <div className="rounded-lg bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                  {error}
                </div>
              )}
              {message && (
                <div className="rounded-lg bg-teal-50 dark:bg-teal-950/40 px-3 py-2 text-xs text-teal-800 dark:text-teal-300">
                  {message}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-stone-600 dark:text-zinc-400 mb-1">
                  Work Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-stone-200 dark:border-zinc-700 bg-stone-50 dark:bg-zinc-900 px-3 py-2 text-xs"
                  placeholder="architect@enterprise.id"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-600 dark:text-zinc-400 mb-1">
                  Password
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-stone-200 dark:border-zinc-700 bg-stone-50 dark:bg-zinc-900 px-3 py-2 text-xs"
                  placeholder="••••••••"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-lg bg-teal-600 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                {loading
                  ? "Authenticating..."
                  : isSignUp
                  ? "Create Private Account (Supabase)"
                  : "Sign In with Supabase"}
              </button>
              <button
                type="button"
                onClick={() => setIsSignUp((p) => !p)}
                className="w-full text-center text-xs text-stone-500 dark:text-zinc-400 hover:underline"
              >
                {isSignUp
                  ? "Already have an account? Sign in"
                  : "Need an account? Sign up"}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLocalWorkspaceSignIn} className="space-y-4">
              <p className="text-xs text-stone-600 dark:text-zinc-400 leading-relaxed">
                Supabase env vars are not set yet, so you can sign in to a{" "}
                <span className="font-semibold text-stone-900 dark:text-zinc-100">
                  Local Isolated Multi-User Workspace
                </span>{" "}
                to test Private Knowledge Base RAG, Encrypted BYOK Vault, and Live LLM Mode right now.
              </p>
              <div>
                <label className="block text-xs font-medium text-stone-600 dark:text-zinc-400 mb-1">
                  Architect User ID / Email
                </label>
                <input
                  type="text"
                  required
                  value={localWorkspaceId}
                  onChange={(e) => setLocalWorkspaceId(e.target.value)}
                  className="w-full rounded-lg border border-stone-200 dark:border-zinc-700 bg-stone-50 dark:bg-zinc-900 px-3 py-2 text-xs font-mono"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-lg bg-teal-600 py-2 text-xs font-semibold text-white hover:bg-teal-700 transition"
              >
                Enter Private Workspace
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

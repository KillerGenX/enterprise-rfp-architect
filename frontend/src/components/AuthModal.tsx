"use client";

import { useState } from "react";
import { Lock, X } from "lucide-react";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (email: string, userId: string) => void;
}

export function AuthModal({ open, onClose, onAuthenticated }: AuthModalProps) {
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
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
          onAuthenticated(data.user.email || email, data.user.id);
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
        if (data.user) {
          onAuthenticated(data.user.email || email, data.user.id);
          onClose();
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 bg-slate-950 text-white">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold">
              Supabase Architect Workspace Auth
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white"
            aria-label="Close authentication modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6">
          {!isSupabaseConfigured ? (
            <div className="space-y-3 text-sm text-slate-600">
              <p className="font-medium text-slate-900">
                Supabase environment variables are not configured yet.
              </p>
              <p className="text-xs leading-relaxed">
                Public Demo Mode works with zero setup! To enable private sign-in and
                Row Level Security (RLS) blueprint persistence, add{" "}
                <code className="bg-slate-100 px-1 py-0.5 rounded">
                  NEXT_PUBLIC_SUPABASE_URL
                </code>{" "}
                and{" "}
                <code className="bg-slate-100 px-1 py-0.5 rounded">
                  NEXT_PUBLIC_SUPABASE_ANON_KEY
                </code>{" "}
                to your environment and run{" "}
                <code className="bg-slate-100 px-1 py-0.5 rounded">
                  docs/supabase_schema.sql
                </code>
                .
              </p>
              <button
                type="button"
                onClick={onClose}
                className="w-full rounded-lg bg-slate-900 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Continue in Demo Mode
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
                  {error}
                </div>
              )}
              {message && (
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-700">
                  {message}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Work Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  placeholder="architect@enterprise.com"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Password
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  placeholder="••••••••"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition"
              >
                {loading
                  ? "Authenticating..."
                  : isSignUp
                  ? "Create Private Account"
                  : "Sign In to Live Workspace"}
              </button>
              <button
                type="button"
                onClick={() => setIsSignUp((p) => !p)}
                className="w-full text-center text-xs text-slate-500 hover:text-slate-900"
              >
                {isSignUp
                  ? "Already have an account? Sign in"
                  : "First time here? Create an account"}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

"use client";

import { useActionState, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signIn } from "@/lib/auth/actions";
import { initialAuthState } from "@/lib/auth/schemas";

function SlowSignInHelp() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), 8000);
    return () => window.clearTimeout(timer);
  }, []);

  if (!visible) return null;
  return (
    <div className="space-y-2 text-sm">
      <p role="status">
        Sign-in is taking longer than usual. You can wait or check if you’re signed in.
        If you’re still signed out, you’ll need to enter your details again.
      </p>
      <Button
        type="button"
        variant="outline"
        className="w-full"
        onClick={() => window.location.replace(`/login${window.location.search}`)}
      >
        Check sign-in status
      </Button>
    </div>
  );
}

export function SignInForm({ next }: { next?: string | null }) {
  const [state, formAction, pending] = useActionState(signIn, initialAuthState);

  return (
    <form action={formAction} className="space-y-4">
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </div>

      <div className="space-y-2">
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </div>

      {state.error ? (
        <p role="alert" data-testid="auth-error" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : null}

      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </Button>
      {pending && <SlowSignInHelp />}
    </form>
  );
}

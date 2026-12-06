'use client';

import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { CASHIER_SCREENS } from '@/components/app/nav';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { setCashierScreensAction } from './actions';

type Cashier = { id: string; name: string; shop: string | null; screens: string[] | null };

// Ce que chaque caissier voit en plus de la caisse.
export function CashierScreens({ cashiers, available }: { cashiers: Cashier[]; available: boolean }) {
  const [state, setState] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(cashiers.map((c) => [c.id, c.screens ?? CASHIER_SCREENS.map((s) => s.key)])),
  );
  const [, start] = useTransition();

  function toggle(id: string, key: string, on: boolean) {
    const before = state[id] ?? [];
    const next = on ? [...new Set([...before, key])] : before.filter((k) => k !== key);
    setState((s) => ({ ...s, [id]: next }));
    start(async () => {
      const r = await setCashierScreensAction(id, next);
      if (!r.ok) {
        toast.error(r.error);
        setState((s) => ({ ...s, [id]: before }));
      }
    });
  }

  if (cashiers.length === 0) return null;
  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle>Écrans des caissiers</CardTitle>
        <CardDescription>
          La caisse est toujours visible. Cochez les autres écrans que chaque caissier peut ouvrir.
          {!available && ' (Pas encore activé : la migration doit être lancée dans Supabase.)'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {cashiers.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3">
              <span className="min-w-44 flex-1 font-semibold">
                {c.name}
                {c.shop && <span className="block text-xs font-normal text-muted-foreground">{c.shop}</span>}
              </span>
              {CASHIER_SCREENS.map((s) => (
                <label key={s.key} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={(state[c.id] ?? []).includes(s.key)}
                    onCheckedChange={(v) => toggle(c.id, s.key, v === true)}
                    disabled={!available}
                  />
                  {s.label}
                </label>
              ))}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

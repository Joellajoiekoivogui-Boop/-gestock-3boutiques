'use client';

import { Plus, Search, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { addBarcodeAction, deleteBarcodeAction } from './actions';

type Product = { id: string; name: string; shop: string | null; codes: string[] };

export function BarcodeManager({ products, available }: { products: Product[]; available: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [, start] = useTransition();
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? products.filter((p) => p.name.toLowerCase().includes(t) || p.codes.some((c) => c.includes(t))) : products;
  }, [products, q]);

  function add(id: string) {
    const code = (drafts[id] ?? '').trim();
    if (!code) return;
    start(async () => {
      const r = await addBarcodeAction(id, code);
      if (!r.ok) toast.error(r.error);
      else {
        setDrafts((d) => ({ ...d, [id]: '' }));
        router.refresh();
      }
    });
  }
  function remove(id: string, code: string) {
    start(async () => {
      const r = await deleteBarcodeAction(id, code);
      if (!r.ok) toast.error(r.error);
      else router.refresh();
    });
  }

  return (
    <Card>
      <CardContent className="pt-6">
        {!available && (
          <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm font-semibold text-amber-900">
            Les codes-barres ne sont pas encore activés : lancez la migration « product_barcodes » dans Supabase.
          </p>
        )}
        <div className="relative mb-4 max-w-md">
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher un produit ou un code" className="pl-9" aria-label="Rechercher" />
        </div>
        <ul className="divide-y">
          {shown.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="min-w-48 flex-1 font-semibold">
                {p.name}
                {p.shop && <span className="block text-xs font-normal text-muted-foreground">{p.shop}</span>}
              </span>
              {p.codes.map((c) => (
                <Badge key={c} variant="secondary" className="gap-1 font-mono">
                  {c}
                  <button type="button" onClick={() => remove(p.id, c)} aria-label={`Retirer le code ${c}`} className="rounded hover:text-destructive">
                    <X className="size-3" aria-hidden />
                  </button>
                </Badge>
              ))}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  add(p.id);
                }}
                className="flex items-center gap-1"
              >
                <Input
                  value={drafts[p.id] ?? ''}
                  onChange={(e) => setDrafts((d) => ({ ...d, [p.id]: e.target.value }))}
                  placeholder="Scanner ou taper le code"
                  className="h-9 w-48 font-mono"
                  aria-label={`Code-barres de ${p.name}`}
                  disabled={!available}
                />
                <button type="submit" className="inline-flex size-9 items-center justify-center rounded-md border hover:bg-muted" aria-label="Ajouter le code" disabled={!available}>
                  <Plus className="size-4" aria-hidden />
                </button>
              </form>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

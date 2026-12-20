'use client';

import { PencilLine } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { amendSaleAction } from '@/app/actions/sale-edit';
import { SaleEditor, type EditorLine, type EditorPayment, type EditorProduct } from '@/components/sales/sale-editor';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';

export function AmendSaleButton({
  saleId,
  receiptNumber,
  lines,
  method,
  products,
  payments,
  currency,
  basePath = '/admin/sales',
}: {
  saleId: string;
  receiptNumber: string;
  lines: EditorLine[];
  method: string;
  products: EditorProduct[];
  payments: EditorPayment[];
  currency: string;
  basePath?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(() => crypto.randomUUID());

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <PencilLine /> Modifier la vente
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Modifier la vente {receiptNumber}</DialogTitle>
          <DialogDescription>
            Changez les quantités, les prix ou le paiement, ajoutez ou retirez des articles. La vente {receiptNumber} sera
            annulée et remplacée par la vente corrigée {receiptNumber.replace(/-M\d+$/, '')}-M… (même date, même caissier). Le
            stock est corrigé et la modification reste dans l’historique.
          </DialogDescription>
        </DialogHeader>
        {open && (
          <SaleEditor
            initialLines={lines}
            initialMethod={method}
            products={products}
            payments={payments}
            currency={currency}
            canEditPrice
            reasonLabel="Motif de la modification"
            submitLabel="Enregistrer la modification"
            onCancel={() => setOpen(false)}
            onSubmit={async (r) => {
              const res = await amendSaleAction({ saleId, key, lines: r.lines, method: r.method, reason: r.reason });
              if (!res.ok) return res.error;
              toast.success(`Vente modifiée : nouveau reçu ${res.data.receiptNumber}.`);
              setKey(crypto.randomUUID());
              setOpen(false);
              router.push(`${basePath}/${res.data.saleId}`);
              return null;
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

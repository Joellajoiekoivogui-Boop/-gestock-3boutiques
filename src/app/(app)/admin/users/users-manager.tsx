'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { KeyRound, Loader2, Pencil, Store, UserPlus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Controller, useForm, useWatch, type Control } from 'react-hook-form';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Switch } from '@/components/ui/switch';
import type { ProfileRow } from '@/lib/database.types';
import { formatDate } from '@/lib/format';
import { PERMISSIONS, ROLE_LABELS, type Permission } from '@/lib/permissions';
import {
  createUserSchema,
  resetPasswordSchema,
  updateUserSchema,
  type CreateUserValues,
  type ResetPasswordValues,
  type UpdateUserValues,
} from '@/lib/validation';
import { createUserAction, resetPasswordAction, updateUserAction } from './actions';

function PermissionsField({
  control,
  disabled,
}: {
  control: Control<CreateUserValues> | Control<UpdateUserValues>;
  disabled: boolean;
}) {
  return (
    <Controller
      control={control as Control<CreateUserValues>}
      name="permissions"
      render={({ field }) => (
        <fieldset className="grid gap-2 rounded-lg border p-3">
          <legend className="px-1 text-sm font-medium">Permissions</legend>
          {disabled && <p className="text-xs text-muted-foreground">Un administrateur dispose de toutes les permissions.</p>}
          {PERMISSIONS.map((p) => {
            const checked = disabled || (field.value ?? []).includes(p.key);
            return (
              <div key={p.key} className="flex items-start gap-2">
                <Checkbox
                  id={`perm-${p.key}`}
                  checked={checked}
                  disabled={disabled}
                  onCheckedChange={(value) => {
                    const current = new Set<Permission>(field.value ?? []);
                    if (value === true) current.add(p.key);
                    else current.delete(p.key);
                    field.onChange([...current]);
                  }}
                  className="mt-0.5"
                />
                <Label htmlFor={`perm-${p.key}`} className="flex-col items-start gap-0.5 font-normal">
                  <span className="font-medium">{p.label}</span>
                  <span className="text-xs text-muted-foreground">{p.description}</span>
                </Label>
              </div>
            );
          })}
        </fieldset>
      )}
    />
  );
}

type Shop = { id: string; name: string };

function ShopField({
  shops,
  id,
  value,
  onChange,
  error,
}: {
  shops: Shop[];
  id: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
}) {
  return (
    <Field label="Boutique" htmlFor={id} error={error} hint="Le caissier ne voit et ne vend que dans cette boutique.">
      <NativeSelect id={id} value={value} aria-invalid={!!error} onChange={(event) => onChange(event.target.value)}>
        <option value="">Choisir la boutique</option>
        {shops.map((shop) => (
          <option key={shop.id} value={shop.id}>
            {shop.name}
          </option>
        ))}
      </NativeSelect>
    </Field>
  );
}

function CreateUserDialog({ onClose, shops, defaultShopId }: { onClose: () => void; shops: Shop[]; defaultShopId?: string | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const form = useForm<CreateUserValues>({
    resolver: zodResolver(createUserSchema),
    defaultValues: {
      fullName: '',
      email: '',
      password: '',
      role: 'cashier',
      permissions: [],
      shopId: defaultShopId ?? (shops.length === 1 ? shops[0]?.id : null),
    },
  });
  const { errors } = form.formState;
  const role = useWatch({ control: form.control, name: 'role' });
  const shopId = useWatch({ control: form.control, name: 'shopId' });

  const submit = form.handleSubmit((values) =>
    startTransition(async () => {
      const result = await createUserAction(values);
      if (!result.ok) {
        for (const [field, messages] of Object.entries(result.fieldErrors ?? {})) {
          if (messages?.[0]) form.setError(field as keyof CreateUserValues, { message: messages[0] });
        }
        toast.error(result.error);
        return;
      }
      toast.success('Compte créé. Communiquez le mot de passe à l’utilisateur en main propre.');
      onClose();
      router.refresh();
    }),
  );

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Nouvel utilisateur</DialogTitle>
            <DialogDescription>Le compte est actif immédiatement. Mot de passe : 10 caractères minimum, lettres et chiffres.</DialogDescription>
          </DialogHeader>
          <Field label="Nom complet" htmlFor="u-name" error={errors.fullName?.message}>
            <Input id="u-name" autoComplete="off" {...form.register('fullName')} />
          </Field>
          <Field label="E-mail" htmlFor="u-email" error={errors.email?.message}>
            <Input id="u-email" type="email" autoComplete="off" {...form.register('email')} />
          </Field>
          <Field label="Mot de passe provisoire" htmlFor="u-password" error={errors.password?.message}>
            <Input id="u-password" type="text" autoComplete="new-password" {...form.register('password')} />
          </Field>
          <Field label="Rôle" htmlFor="u-role">
            <NativeSelect id="u-role" {...form.register('role')}>
              <option value="cashier">{ROLE_LABELS.cashier}</option>
              <option value="admin">{ROLE_LABELS.admin}</option>
            </NativeSelect>
          </Field>
          {shops.length > 0 && role !== 'admin' && (
            <ShopField
              shops={shops}
              id="u-shop"
              value={shopId ?? ''}
              onChange={(v) => form.setValue('shopId', v || null, { shouldValidate: false })}
              error={errors.shopId?.message}
            />
          )}
          <PermissionsField control={form.control} disabled={role === 'admin'} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Annuler
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />} Créer le compte
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditUserDialog({
  user,
  isSelf,
  onClose,
  shops,
}: {
  user: ProfileRow;
  isSelf: boolean;
  onClose: () => void;
  shops: Shop[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const form = useForm<UpdateUserValues>({
    resolver: zodResolver(updateUserSchema),
    defaultValues: {
      id: user.id,
      fullName: user.full_name,
      role: user.role,
      // Une ancienne permission qui n'est plus proposée (ex. « manage_stock ») est ignorée.
      permissions: user.permissions.filter((p): p is Permission => PERMISSIONS.some((k) => k.key === p)),
      isActive: user.is_active,
      shopId: user.shop_id ?? null,
    },
  });
  const { errors } = form.formState;
  const role = useWatch({ control: form.control, name: 'role' });
  const shopId = useWatch({ control: form.control, name: 'shopId' });

  const submit = form.handleSubmit((values) =>
    startTransition(async () => {
      const result = await updateUserAction(values);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success('Utilisateur mis à jour.');
      onClose();
      router.refresh();
    }),
  );

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Modifier {user.full_name || user.email}</DialogTitle>
            <DialogDescription>{user.email}</DialogDescription>
          </DialogHeader>
          <Field label="Nom complet" htmlFor="e-name" error={errors.fullName?.message}>
            <Input id="e-name" {...form.register('fullName')} />
          </Field>
          <Field label="Rôle" htmlFor="e-role" hint={isSelf ? 'Vous ne pouvez pas modifier votre propre rôle.' : undefined}>
            {isSelf ? (
              <Input id="e-role" value={ROLE_LABELS[user.role]} readOnly />
            ) : (
              <NativeSelect id="e-role" {...form.register('role')}>
                <option value="cashier">{ROLE_LABELS.cashier}</option>
                <option value="admin">{ROLE_LABELS.admin}</option>
              </NativeSelect>
            )}
          </Field>
          {shops.length > 0 && role !== 'admin' && (
            <ShopField
              shops={shops}
              id="e-shop"
              value={shopId ?? ''}
              onChange={(v) => form.setValue('shopId', v || null, { shouldValidate: false })}
              error={errors.shopId?.message}
            />
          )}
          <PermissionsField control={form.control} disabled={role === 'admin'} />
          <Controller
            control={form.control}
            name="isActive"
            render={({ field }) => (
              <div className="flex items-center justify-between rounded-lg border p-3">
                <Label htmlFor="e-active" className="flex-col items-start gap-0.5">
                  Compte actif
                  <span className="text-xs font-normal text-muted-foreground">
                    Un compte désactivé ne peut plus se connecter ; son historique est conservé.
                  </span>
                </Label>
                <Switch id="e-active" checked={field.value} onCheckedChange={field.onChange} disabled={isSelf} />
              </div>
            )}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Annuler
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />} Enregistrer
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PasswordDialog({ user, onClose }: { user: ProfileRow; onClose: () => void }) {
  const [pending, startTransition] = useTransition();
  const form = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { id: user.id, password: '' },
  });
  const submit = form.handleSubmit((values) =>
    startTransition(async () => {
      const result = await resetPasswordAction(values);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success('Mot de passe modifié.');
      onClose();
    }),
  );
  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent>
        <form onSubmit={submit} noValidate className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Nouveau mot de passe</DialogTitle>
            <DialogDescription>Pour {user.full_name || user.email}. 10 caractères minimum, lettres et chiffres.</DialogDescription>
          </DialogHeader>
          <Field label="Mot de passe" htmlFor="p-password" error={form.formState.errors.password?.message}>
            <Input id="p-password" type="text" autoComplete="new-password" {...form.register('password')} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Annuler
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />} Enregistrer
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function UsersManager({
  users,
  currentUserId,
  canManageAuth,
  shops = [],
}: {
  users: ProfileRow[];
  currentUserId: string;
  canManageAuth: boolean;
  shops?: Shop[];
}) {
  const shopName = new Map(shops.map((s) => [s.id, s.name]));
  // Nouvel utilisateur : false = fermé ; sinon la boutique proposée (ou null).
  const [creating, setCreating] = useState<false | { shopId: string | null }>(false);
  const [editing, setEditing] = useState<ProfileRow | null>(null);
  const [password, setPassword] = useState<ProfileRow | null>(null);
  const permissionLabel = new Map<string, string>(PERMISSIONS.map((p) => [p.key, p.label]));

  const admins = users.filter((u) => u.role === 'admin');
  const cashiers = users.filter((u) => u.role !== 'admin');
  const known = new Set(shops.map((s) => s.id));
  const orphans = cashiers.filter((u) => !u.shop_id || !known.has(u.shop_id));

  const card = (u: ProfileRow) => {
    const initials = (u.full_name || u.email || '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w.charAt(0).toUpperCase())
      .join('');
    return (
      <li key={u.id}>
        <article className={cn('flex h-full flex-col rounded-xl bg-card p-5 shadow-card', !u.is_active && 'opacity-70')}>
          <div className="flex items-start gap-4">
            <span
              aria-hidden
              className={cn(
                'flex size-12 shrink-0 items-center justify-center rounded-full font-serif text-lg font-bold',
                u.role === 'admin' ? 'bg-forest text-forest-foreground' : 'bg-forest-soft text-forest',
              )}
            >
              {initials}
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="truncate text-lg leading-snug font-bold">{u.full_name || '—'}</h3>
              <p className="truncate text-sm text-muted-foreground">{u.email}</p>
              {u.id === currentUserId && (
                <Badge className="mt-1 border-transparent bg-forest-soft text-forest">Votre compte</Badge>
              )}
            </div>
            {u.is_active ? (
              <Badge className="border-transparent bg-forest-soft text-forest">Actif</Badge>
            ) : (
              <Badge variant="destructive">Désactivé</Badge>
            )}
          </div>
          <dl className="mt-4 grid gap-2 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Rôle</dt>
              <dd className="font-semibold">{ROLE_LABELS[u.role]}</dd>
            </div>
            {shops.length > 0 && (
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Boutique</dt>
                <dd className={cn('font-semibold', u.role !== 'admin' && !u.shop_id && 'text-destructive')}>
                  {u.role === 'admin' ? 'Toutes' : u.shop_id ? (shopName.get(u.shop_id) ?? '—') : 'À choisir'}
                </dd>
              </div>
            )}
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Compte créé le</dt>
              <dd className="tabular-nums">{formatDate(u.created_at)}</dd>
            </div>
          </dl>
          <div className="mt-3 mb-4 flex flex-wrap gap-1.5">
            {u.role === 'admin' ? (
              <Badge variant="secondary">Tous les droits</Badge>
            ) : !u.permissions.some((p) => permissionLabel.has(p)) ? (
              <Badge variant="secondary">Caisse et ses ventes</Badge>
            ) : (
              u.permissions.filter((p) => permissionLabel.has(p)).map((p) => (
                <Badge key={p} variant="secondary">
                  {permissionLabel.get(p) ?? p}
                </Badge>
              ))
            )}
          </div>
          <div className="mt-auto flex gap-2 border-t pt-3">
            <Button variant="outline" size="sm" className="flex-1" onClick={() => setEditing(u)} aria-label={`Modifier ${u.full_name}`}>
              <Pencil /> Modifier
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="flex-1"
              onClick={() => setPassword(u)}
              disabled={!canManageAuth}
              aria-label={`Changer le mot de passe de ${u.full_name}`}
            >
              <KeyRound /> Mot de passe
            </Button>
          </div>
        </article>
      </li>
    );
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        {!canManageAuth ? (
          <p className="rounded-md bg-warning px-3 py-2 text-sm text-warning-foreground">
            Création de comptes et mots de passe indisponibles : SUPABASE_SERVICE_ROLE_KEY n’est pas configurée.
          </p>
        ) : (
          <span />
        )}
        <Button onClick={() => setCreating({ shopId: null })} disabled={!canManageAuth}>
          <UserPlus /> Nouvel utilisateur
        </Button>
      </div>
      {/* Rangés par boutique : on voit d'un coup d'œil les caissières de chacune. */}
      {shops.length === 0 ? (
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{users.map(card)}</ul>
      ) : (
        <div className="space-y-8">
          {shops.map((shop) => {
            const rows = cashiers.filter((u) => u.shop_id === shop.id);
            const active = rows.filter((u) => u.is_active).length;
            return (
              <section key={shop.id} aria-labelledby={`shop-${shop.id}`} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 id={`shop-${shop.id}`} className="flex flex-wrap items-center gap-2 font-serif text-xl font-bold">
                    <Store className="size-5 text-primary-strong" aria-hidden /> {shop.name}
                    <span className="text-base font-semibold text-muted-foreground">
                      · {active} caissière{active > 1 ? 's' : ''} active{active > 1 ? 's' : ''}
                    </span>
                  </h2>
                  <Button variant="outline" size="sm" onClick={() => setCreating({ shopId: shop.id })} disabled={!canManageAuth}>
                    <UserPlus /> Ajouter une caissière
                  </Button>
                </div>
                {rows.length ? (
                  <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{rows.map(card)}</ul>
                ) : (
                  <p className="rounded-xl bg-card px-5 py-4 text-muted-foreground shadow-card">Aucune caissière pour l’instant.</p>
                )}
              </section>
            );
          })}
          {orphans.length > 0 && (
            <section aria-labelledby="shop-none" className="space-y-3">
              <h2 id="shop-none" className="font-serif text-xl font-bold text-destructive">
                Boutique à choisir · {orphans.length}
              </h2>
              <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{orphans.map(card)}</ul>
            </section>
          )}
          {admins.length > 0 && (
            <section aria-labelledby="shop-admins" className="space-y-3">
              <h2 id="shop-admins" className="font-serif text-xl font-bold">
                Administrateurs · toutes les boutiques
              </h2>
              <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{admins.map(card)}</ul>
            </section>
          )}
        </div>
      )}
      {creating && <CreateUserDialog shops={shops} defaultShopId={creating.shopId} onClose={() => setCreating(false)} />}
      {editing && <EditUserDialog
          shops={shops}
          user={editing}
          isSelf={editing.id === currentUserId}
          onClose={() => setEditing(null)}
        />}
      {password && <PasswordDialog user={password} onClose={() => setPassword(null)} />}
    </>
  );
}

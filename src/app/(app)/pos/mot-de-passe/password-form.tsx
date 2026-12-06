'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Eye, EyeOff, KeyRound, Loader2 } from 'lucide-react';
import { useState, useTransition } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { changeOwnPasswordSchema, type ChangeOwnPasswordValues } from '@/lib/validation';
import { changeOwnPasswordAction } from './actions';

export function PasswordForm() {
  const [pending, startTransition] = useTransition();
  const [show, setShow] = useState(false);
  const form = useForm<ChangeOwnPasswordValues>({
    resolver: zodResolver(changeOwnPasswordSchema),
    defaultValues: { current: '', password: '', confirm: '' },
  });
  const { errors } = form.formState;

  const submit = form.handleSubmit((values) =>
    startTransition(async () => {
      const result = await changeOwnPasswordAction(values);
      if (!result.ok) {
        for (const [name, messages] of Object.entries(result.fieldErrors ?? {})) {
          if (messages?.[0]) form.setError(name as keyof ChangeOwnPasswordValues, { message: messages[0] });
        }
        toast.error(result.error);
        return;
      }
      form.reset();
      toast.success('Mot de passe changé. Utilisez le nouveau à la prochaine connexion.');
    }),
  );

  const input = (name: keyof ChangeOwnPasswordValues, autoComplete: string) => (
    <Input
      id={`pw-${name}`}
      type={show ? 'text' : 'password'}
      autoComplete={autoComplete}
      className="h-12 rounded-full px-5 text-base"
      aria-invalid={!!errors[name]}
      aria-describedby={errors[name] ? `pw-${name}-error` : undefined}
      {...form.register(name)}
    />
  );

  return (
    <form onSubmit={submit} noValidate className="grid max-w-md gap-4 rounded-xl bg-card p-6 shadow-card">
      <Field label="Mot de passe actuel" htmlFor="pw-current" error={errors.current?.message}>
        {input('current', 'current-password')}
      </Field>
      <Field label="Nouveau mot de passe" htmlFor="pw-password" error={errors.password?.message} hint="10 caractères minimum, avec des lettres et des chiffres.">
        {input('password', 'new-password')}
      </Field>
      <Field label="Nouveau mot de passe (encore une fois)" htmlFor="pw-confirm" error={errors.confirm?.message}>
        {input('confirm', 'new-password')}
      </Field>
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        aria-pressed={show}
        className="flex w-fit items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground"
      >
        {show ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
        {show ? 'Masquer les mots de passe' : 'Afficher les mots de passe'}
      </button>
      <Button type="submit" size="xl" disabled={pending} className="mt-1">
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <KeyRound aria-hidden />} Changer mon mot de passe
      </Button>
    </form>
  );
}

import type { Metadata } from 'next';
import { PageHeader } from '@/components/app/page-header';
import { requireUser } from '@/lib/auth';
import { PasswordForm } from './password-form';

export const metadata: Metadata = { title: 'Mon mot de passe' };

// Chaque utilisateur (caissière comprise) peut changer SON mot de passe.
// Mot de passe oublié : c'est l'administrateur qui en donne un nouveau (Utilisateurs).
export default async function MyPasswordPage() {
  const session = await requireUser();
  return (
    <div className="space-y-6">
      <PageHeader
        title="Mon mot de passe"
        description={`Compte : ${session.email ?? session.profile.full_name}. Mot de passe oublié ? Demandez-en un nouveau à l’administrateur.`}
      />
      <PasswordForm />
    </div>
  );
}

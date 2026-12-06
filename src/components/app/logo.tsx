import Image from 'next/image';
import { cn } from '@/lib/utils';

// Logo officiel : celui téléversé dans Paramètres (Supabase Storage).
// Tant qu'aucun logo n'est téléversé : le « MK » et l'hôtel du logo fourni
// (public/logo-mark.png, découpé dans public/logo-massagui.jpg).
export function Logo({
  logoUrl,
  name,
  size = 40,
  className,
}: {
  logoUrl: string | null | undefined;
  name: string;
  size?: number;
  className?: string;
}) {
  if (logoUrl) {
    return (
      <Image
        src={logoUrl}
        alt={`Logo ${name}`}
        width={size}
        height={size}
        className={cn('shrink-0 object-contain', className)}
        style={{ width: size, height: size }}
        unoptimized
      />
    );
  }
  return (
    <Image
      src="/logo-mark.png"
      alt={`Logo ${name}`}
      width={size}
      height={size}
      className={cn('shrink-0 bg-white object-contain', className)}
      style={{ width: size, height: size }}
      unoptimized
    />
  );
}

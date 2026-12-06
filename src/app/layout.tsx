import type { Metadata, Viewport } from 'next';
import { MotionProvider } from '@/components/motion/motion-provider';
import { Toaster } from '@/components/ui/sonner';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/montserrat/700.css';
import '@fontsource/montserrat/800.css';
import '@fontsource/montserrat/800-italic.css';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'MassaGui Fils SARL.U', template: '%s · MassaGui Fils' },
  description: 'Gestion du restaurant MassaGui Fils SARL.U : caisse, reçus, stocks et rapports.',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: '#022042',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>
        <MotionProvider>{children}</MotionProvider>
        <Toaster />
      </body>
    </html>
  );
}

import type { Metadata } from 'next';
import { CustomerScreen } from './customer-screen';

export const metadata: Metadata = { title: 'Écran client', robots: { index: false, follow: false } };

export default function CustomerScreenPage() {
  return <CustomerScreen />;
}

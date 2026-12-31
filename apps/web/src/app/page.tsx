import type { Metadata } from 'next'
import { HomePage } from '@/components/home/home-page'

export const metadata: Metadata = {
  title: 'XCP DEX - Trade Crypto Peer-to-Peer',
  description:
    'Real-time trading volume, top pairs, dispensers, and leaderboards for the Counterparty DEX.',
  openGraph: {
    title: 'XCP DEX - Trade Crypto Peer-to-Peer',
    description: 'Live metrics for the Bitcoin-native Counterparty DEX.',
  },
}

export default function Page() {
  return <HomePage />
}

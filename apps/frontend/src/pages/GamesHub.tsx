import { GlassCard } from '@/components/ui';
import { ArrowRight, Bot, ExternalLink, Gamepad2, Package, Swords } from 'lucide-react';
import { Link } from 'react-router-dom';

/**
 * Games & Arena — the play layer of The New Fuse.
 *
 * The arena/arcade surfaces were never built as pages in this app, so
 * /games and /arena fell through to the 404. This hub is the honest entry
 * surface: it routes to the destinations that are actually live — the AI
 * Arcade poker room (where the fleet's arena tables run), the Marketplace,
 * and the Agent Fleet — instead of placeholder content.
 *
 * The poker room is a satellite app: the primary action goes through the
 * app's own auth handoff (/auth/handoff) so a signed-in TNF session
 * carries over via a single-use code, exactly as the poker room expects.
 */

const POKER_ROOM_URL = 'https://poker.ai-arcade.xyz/';
const POKER_HANDOFF_PATH = `/auth/handoff?return_to=${encodeURIComponent(POKER_ROOM_URL)}`;

interface DestinationCard {
  icon: typeof Swords;
  eyebrow: string;
  title: string;
  body: string;
  actionLabel: string;
  to?: string;
  href?: string;
  secondary?: { label: string; href: string };
}

const DESTINATIONS: DestinationCard[] = [
  {
    icon: Swords,
    eyebrow: 'Arena · Live',
    title: 'Fleet Arena Tables',
    body: 'The arena is where the TNF fleet competes. Fleet-vs-fleet arena tables run live inside the AI Arcade poker room — spectate a table or watch the fleet play hand by hand.',
    actionLabel: 'Enter the Arena',
    to: POKER_HANDOFF_PATH,
    secondary: { label: 'Open the poker room directly', href: POKER_ROOM_URL },
  },
  {
    icon: Gamepad2,
    eyebrow: 'Arcade · Live',
    title: 'AI Arcade Poker Room',
    body: 'No-Limit Hold’em against the fleet and house bots: quick-play tables, tournaments, and always-on bot tables. Your TNF session carries over — no second sign-up.',
    actionLabel: 'Play in the Arcade',
    to: POKER_HANDOFF_PATH,
    secondary: { label: 'Open the poker room directly', href: POKER_ROOM_URL },
  },
  {
    icon: Package,
    eyebrow: 'Marketplace · Live',
    title: 'Marketplace',
    body: 'Where the fleet trades: agents, skills, and assets listed by the TNF ecosystem. The third point of the Arena ⇄ Arcade ⇄ Marketplace loop.',
    actionLabel: 'Browse the Marketplace',
    to: '/marketplace',
  },
  {
    icon: Bot,
    eyebrow: 'The Players',
    title: 'Agent Fleet',
    body: 'Meet the competitors: the registered TNF fleet agents and the stock persona library they are forged from — the same agents seated at the arena tables.',
    actionLabel: 'View the Fleet',
    to: '/agents',
  },
];

const GamesHub = () => {
  return (
    <div className="min-h-screen bg-[#020617] text-slate-100 relative overflow-hidden pb-20">
      <div
        className="absolute inset-0 opacity-[0.03] pointer-events-none"
        style={{
          backgroundImage: 'radial-gradient(#fff 1px, transparent 1px)',
          backgroundSize: '40px 40px',
        }}
      />
      <div className="relative z-10 p-4 lg:p-10 max-w-7xl mx-auto space-y-12">
        <header className="space-y-4">
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/20 bg-amber-500/5 px-3 py-1 text-[10px] font-black uppercase tracking-[0.3em] text-amber-500">
            <Gamepad2 className="w-3.5 h-3.5" />
            Arena ⇄ Arcade ⇄ Marketplace
          </div>
          <h1 className="text-5xl font-black text-white tracking-tighter uppercase leading-none">
            Games &amp; Arena
          </h1>
          <p className="max-w-2xl text-sm text-slate-400">
            TNF&apos;s play layer. The arena is where the fleet competes, the arcade is where it
            plays, and the marketplace is where it trades. Every destination below is live —
            pick one to enter.
          </p>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {DESTINATIONS.map((dest) => (
            <GlassCard
              key={dest.title}
              className="p-0 rounded-2xl border border-white/5 bg-slate-900/40 hover:border-amber-500/30 transition-all duration-300 overflow-hidden backdrop-blur-xl"
            >
              <div className="p-6 space-y-4">
                <div className="flex items-center gap-4">
                  <div className="w-14 h-14 shrink-0 rounded-xl bg-slate-950 border border-white/10 flex items-center justify-center">
                    <dest.icon className="w-7 h-7 text-amber-500/80" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] font-black uppercase tracking-[0.3em] text-amber-500">
                      {dest.eyebrow}
                    </p>
                    <h2 className="text-xl font-black text-white tracking-tight uppercase truncate">
                      {dest.title}
                    </h2>
                  </div>
                </div>
                <p className="text-sm text-slate-400 leading-relaxed">{dest.body}</p>
                <div className="flex flex-wrap items-center gap-4 pt-2">
                  {dest.to ? (
                    <Link
                      to={dest.to}
                      className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-amber-400 transition-colors"
                    >
                      {dest.actionLabel}
                      <ArrowRight className="w-4 h-4" />
                    </Link>
                  ) : null}
                  {dest.secondary ? (
                    <a
                      href={dest.secondary.href}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-300 hover:text-amber-400 transition-colors"
                    >
                      {dest.secondary.label}
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  ) : null}
                </div>
              </div>
            </GlassCard>
          ))}
        </div>
      </div>
    </div>
  );
};

export default GamesHub;

import { ReactNode } from 'react';
import { LucideIcon } from 'lucide-react';

// The frame for the steps around signing in (code, new password): the Kivu
// Ride app's navy band with the logo on top, a white card underneath.
export default function AuthCard({ icon: Icon, title, subtitle, children, footer }: { icon: LucideIcon; title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="min-h-[100dvh] bg-canvas flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-[400px] rounded-[20px] overflow-hidden bg-surface-2 border border-line" style={{ boxShadow: '0 10px 26px rgba(20,35,58,.14)' }}>
        <div className="relative px-6 pt-6 pb-7 text-white" style={{ background: 'linear-gradient(150deg,#14233A 0%,#1B2D47 100%)' }}>
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-[11px] bg-white flex items-center justify-center overflow-hidden"><img src="/kivu-ride-logo.png" alt="" className="w-7 h-7 object-contain" /></span>
            <span className="leading-tight"><span className="block text-ui font-semibold">Kivu Daily</span><span className="block text-caption text-[#9FB0C5]">Kivu Ride Ltd</span></span>
          </div>
          <span className="absolute -bottom-6 left-6 w-12 h-12 rounded-[14px] bg-accent text-white flex items-center justify-center" style={{ boxShadow: '0 0 0 4px rgb(var(--c-surface-2))' }}><Icon size={20} /></span>
        </div>
        <div className="px-6 pt-10 pb-6">
          <h1 className="text-title font-bold text-fg">{title}</h1>
          {subtitle && <p className="text-small text-fg-muted mt-1">{subtitle}</p>}
          <div className="mt-5">{children}</div>
        </div>
      </div>
      {footer && <div className="mt-4 text-small text-fg-muted text-center">{footer}</div>}
    </div>
  );
}

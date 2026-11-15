import { Logo } from "./nav-icons";

/** Gold header and pinstripe around the signed-out and onboarding screens. */
export function AuthFrame({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="auth">
      <header className="top"><div className="top-in"><span className="mark"><Logo />AlumWorks</span></div></header>
      <div className="pin" />
      <main className="auth-card" style={wide ? { width: "min(720px, calc(100vw - 32px))" } : undefined}>{children}</main>
    </div>
  );
}

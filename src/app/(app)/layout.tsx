import { AppProvider } from "@/components/store";
import { Shell } from "@/components/shell";
import { getSnapshot } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const snap = await getSnapshot();
  return (
    <AppProvider snap={snap}>
      <Shell>{children}</Shell>
    </AppProvider>
  );
}

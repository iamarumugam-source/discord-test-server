import { Radio } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { CardHeader, CardTitle } from "@/components/ui/card";
import type { FeedStatus } from "@/hooks/use-dashboard-feed";

export function DashboardHeader({ status }: { status: FeedStatus }) {
  return (
    <CardHeader asChild className="mb-5 flex items-center justify-between gap-4 p-0">
      <header>
        <CardTitle asChild className="flex items-center gap-3 text-xl tracking-tight sm:text-2xl">
          <h1>
            <Badge aria-hidden className="grid size-10 place-items-center rounded-xl border-0 bg-accent/15 p-0 text-accent">
              <Radio size={20} />
            </Badge>
            Discord Thread Feed
          </h1>
        </CardTitle>
        <Badge role="status" className={status === "Live" ? "text-emerald-300" : "text-muted-foreground"}>
          <Badge aria-hidden className="size-1.5 border-0 bg-current p-0" />
          {status}
        </Badge>
      </header>
    </CardHeader>
  );
}

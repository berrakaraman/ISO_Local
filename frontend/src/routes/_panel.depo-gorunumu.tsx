// Eski adres: Depo Gorunumu artik Depo sayfasinin "Gorunum" sekmesi (components/depo/Gorunum.tsx).
import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_panel/depo-gorunumu")({
  beforeLoad: () => {
    throw redirect({ to: "/depo" as any, search: { sekme: "gorunum" } as any, replace: true });
  },
});

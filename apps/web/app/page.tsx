import { Dashboard } from "@/components/dashboard";

export const dynamic = "force-dynamic";

export default function Home() {
  return <Dashboard apiUrl={process.env.API_PUBLIC_URL ?? "http://localhost:8000"} />;
}

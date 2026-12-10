"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { me } from "@/lib/auth";

export default function Home() {
  const router = useRouter();

  useEffect(() => {
    let ignore = false;
    me().then((user) => {
      if (!ignore) router.replace(user ? "/dashboard" : "/login");
    });
    return () => {
      ignore = true;
    };
  }, [router]);

  return (
    <main className="grid min-h-dvh flex-1 place-items-center">
      <LoaderCircle className="h-6 w-6 animate-spin text-haze" aria-label="Cargando" />
    </main>
  );
}

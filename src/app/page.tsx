import { getServerSession } from "next-auth/next";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/authOptions";

export default async function Home() {
  const session = await getServerSession(authOptions);
  if (session?.user?.role && session?.user?.id) {
    redirect("/dashboard");
  }
  redirect("/login");
}

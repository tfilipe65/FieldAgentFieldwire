import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { BRAND } from "@/lib/brand";
import { LoginForm } from "./LoginForm";

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  return <div className="login"><LoginForm name={BRAND.name} /></div>;
}

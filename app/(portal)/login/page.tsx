import { AuthForm } from "../auth-form";

export const metadata = { title: "เข้าสู่ระบบ | Mini ERP API" };

export default function LoginPage() {
  return <AuthForm mode="login" />;
}

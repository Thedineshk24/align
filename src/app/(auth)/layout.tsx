import { SubmitButton } from "@/components/shared/action-form";
import { PublicFooter, PublicHeader } from "@/components/shared/public-frame";
import { startDemoAction } from "@/features/demo/actions";
import { demoMode } from "@/lib/public-mode";

/** Sign-in and sign-up look like the landing page. A company's own installation has no landing page, demo or footer. */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  const demo = demoMode();
  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col px-6">
      <PublicHeader home={demo}>
        {demo && (
          <form action={startDemoAction}>
            <SubmitButton variant="outline" size="default" busy="Opening the demo…">Try the demo</SubmitButton>
          </form>
        )}
      </PublicHeader>
      {children}
      {demo && <PublicFooter />}
    </div>
  );
}

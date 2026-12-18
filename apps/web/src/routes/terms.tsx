import { Policy } from "~/components/policy-content";
import { SiteFooter } from "~/components/site-footer";
import { SiteHeader } from "~/components/site-header";
import { termsSections } from "~/lib/policy-text";

export default function Terms() {
  return (
    <>
      <SiteHeader />
      <Policy title="Terms of service" sections={termsSections} />
      <SiteFooter />
    </>
  );
}

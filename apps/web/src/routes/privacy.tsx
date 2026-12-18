import { Policy } from "~/components/policy-content";
import { SiteFooter } from "~/components/site-footer";
import { SiteHeader } from "~/components/site-header";
import { privacySections } from "~/lib/policy-text";

export default function Privacy() {
  return (
    <>
      <SiteHeader />
      <Policy title="Privacy policy" sections={privacySections} />
      <SiteFooter />
    </>
  );
}

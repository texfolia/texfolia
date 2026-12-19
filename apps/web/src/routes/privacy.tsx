import { SiteFooter } from "~/components/site-footer";
import { SiteHeader } from "~/components/site-header";
import Content, { headings } from "~/content/privacy.mdx";
import { SiteDocument } from "~/layouts/site-document";

export default function Privacy() {
  return (
    <>
      <SiteHeader />
      <SiteDocument title="Privacy policy" headings={headings}>
        <Content />
      </SiteDocument>
      <SiteFooter />
    </>
  );
}

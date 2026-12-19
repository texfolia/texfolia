import { SiteFooter } from "~/components/site-footer";
import { SiteHeader } from "~/components/site-header";
import Content, { headings } from "~/content/terms.mdx";
import { SiteDocument } from "~/layouts/site-document";

export default function Terms() {
  return (
    <>
      <SiteHeader />
      <SiteDocument title="Terms of service" headings={headings}>
        <Content />
      </SiteDocument>
      <SiteFooter />
    </>
  );
}

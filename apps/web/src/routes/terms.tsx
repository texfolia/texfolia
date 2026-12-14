import { Policy } from "~/components/site/policy";
import { termsSections } from "~/lib/policy-text";

export default function Terms() {
  return <Policy title="Terms of service" sections={termsSections} />;
}

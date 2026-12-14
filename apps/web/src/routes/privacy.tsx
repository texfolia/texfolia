import { Policy } from "~/components/site/policy";
import { privacySections } from "~/lib/policy-text";

export default function Privacy() {
  return <Policy title="Privacy policy" sections={privacySections} />;
}
